"""Testa o servidor de ponta a ponta contra corretoras a fingir.   python testes/teste_servidor.py"""
import asyncio
import os
import sys
import tempfile
import time
from datetime import datetime, timezone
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
        print("FALHOU:", nome, extra)


async def principal():
    dono, agente = Account.create(), Account.create()
    k, b, h = KrakenFalsa(), BitstampFalsa(), HyperliquidFalsa(dono.address, agente.address)
    sk, sb, sh = [TestServer(x.app()) for x in (k, b, h)]
    for s in (sk, sb, sh):
        await s.start_server()
    C.Kraken.BASE = str(sk.make_url("")).rstrip("/")
    C.Bitstamp.BASE = C.Bitstamp.BASE_TESTE = str(sb.make_url("")).rstrip("/")
    C.Hyperliquid.BASE = C.Hyperliquid.BASE_TESTE = str(sh.make_url("")).rstrip("/")
    b.cache = 0.6; C.Bitstamp.ATRASO = 0.8; S.Servidor.ESPERA = 1.5; S.Servidor.ORFA = 1.5; S.Servidor.RONDA = 0.3; C.Hyperliquid.RITMO = 2

    pasta = tempfile.mkdtemp()
    dados = S.Dados(pasta)
    dados.d["senha"] = S.resumo("senha-certa"); dados.gravar()
    ver("ficheiro das chaves só para o dono", oct(os.stat(dados.f).st_mode)[-3:] == "600")
    srv = S.Servidor(dados)
    cli = TestClient(TestServer(srv.app()))
    await cli.start_server()
    n = 0

    async def p(metodo, rota, corpo=None, senha="senha-certa", origem="https://pedroiralmeida.github.io"):
        nonlocal n
        if metodo == "POST" and corpo is not None and "pedido" not in corpo:
            n += 1; corpo = {**corpo, "pedido": f"pedido-{n:06d}"}
        r = await cli.request(metodo, "/api" + rota, json=corpo, headers={"Authorization": f"Bearer {senha}", **({"Origin": origem} if origem else {})})
        return r.status, (await r.json() if r.content_type == "application/json" else None), r.headers

    # ---------- Porta de entrada ----------
    ver("senha errada", (await p("GET", "/estado", senha="outra"))[0] == 401)
    e, j, cab = await p("GET", "/estado")
    ver("senha certa", e == 200 and j["corretoras"]["kraken"]["ligada"] is False and cab["Access-Control-Allow-Origin"].endswith("github.io"))
    ver("outro site não entra", (await p("GET", "/estado", origem="https://mau.exemplo"))[0] == 403)
    r = await cli.request("OPTIONS", "/api/ordens", headers={"Origin": "https://pedroiralmeida.github.io", "Access-Control-Request-Method": "POST"})
    ver("pergunta prévia do browser", r.status == 204 and "authorization" in r.headers["Access-Control-Allow-Headers"])
    r = await cli.request("OPTIONS", "/api/ordens", headers={"Origin": "https://mau.exemplo"})
    ver("pergunta prévia de outro site", r.status == 403 and "Access-Control-Allow-Origin" not in r.headers)
    ver("corretora por ligar", "não está ligada" in (await p("POST", "/ordens", {"corretora": "kraken", "valor": 10}))[1]["detail"])

    # ---------- Ligar ----------
    e, j, _ = await p("PUT", "/corretoras/kraken", {"chave": "x", "segredo": k.SEGREDO, "ambiente": "real"})
    ver("chave errada da Kraken", e == 400 and "não estão certos" in j["detail"], j)
    ver("segredo mal copiado", "formato" in (await p("PUT", "/corretoras/kraken", {"chave": k.CHAVE, "segredo": "abc", "ambiente": "real"}))[1]["detail"])
    ver("Kraken sem contas de teste", (await p("PUT", "/corretoras/kraken", {"chave": k.CHAVE, "segredo": k.SEGREDO, "ambiente": "teste"}))[0] == 400)
    ver("ligar Kraken", (await p("PUT", "/corretoras/kraken", {"chave": k.CHAVE, "segredo": k.SEGREDO, "ambiente": "real"}))[0] == 200)
    e, j, _ = await p("PUT", "/corretoras/bitstamp", {"chave": b.CHAVE, "segredo": "mau", "ambiente": "teste"})
    ver("segredo errado da Bitstamp", "não aceitou a chave" in j["detail"], j)
    ver("ligar Bitstamp", (await p("PUT", "/corretoras/bitstamp", {"chave": b.CHAVE, "segredo": b.SEGREDO, "ambiente": "teste"}))[0] == 200)
    ver("recusa a chave da própria carteira", "pode levantar dinheiro" in (await p("PUT", "/corretoras/hyperliquid", {"endereco": dono.address, "segredo": dono.key.hex(), "ambiente": "teste"}))[1]["detail"])
    ver("API wallet por aprovar", "não está aprovada" in (await p("PUT", "/corretoras/hyperliquid", {"endereco": dono.address, "segredo": Account.create().key.hex(), "ambiente": "teste"}))[1]["detail"])
    e, j, _ = await p("PUT", "/corretoras/hyperliquid", {"endereco": dono.address, "segredo": agente.key.hex(), "ambiente": "teste"})
    ver("ligar Hyperliquid", e == 200, j)
    e, j, _ = await p("GET", "/estado")
    ver("as três ligadas, sem mostrar chaves", all(x["ligada"] for x in j["corretoras"].values()) and k.SEGREDO not in str(j))
    e, j, _ = await p("GET", "/conta")
    ver("saldos", j["saldos"]["kraken"] == {"total": 1000, "livre": 800} and j["saldos"]["bitstamp"]["livre"] == 700 and j["saldos"]["hyperliquid"]["livre"] == 600, j["saldos"])

    # ---------- Limites ----------
    ordem = {"corretora": "kraken", "moeda": "SOL", "lado": "long", "tipo": "mercado", "valor": 500, "alav": 5, "stop": 97.004, "alvo": 110}
    ver("ordem acima do limite", "só aceita ordens até 50" in (await p("POST", "/ordens", ordem))[1]["detail"])
    ver("limite acima do teto", (await p("PUT", "/limites", {"ordem": 5000}))[0] == 400)
    ver("subir o limite", (await p("PUT", "/limites", {"ordem": 1000}))[1]["ordem"] == 1000)
    for mau in ({"valor": -5}, {"valor": "500"}, {"lado": "cima"}, {"alav": 0}, {"tipo": "limite"}, {"moeda": "NAOEXISTE"}, {"stop": -1}):
        ver(f"ordem inválida {mau}", (await p("POST", "/ordens", {**ordem, **mau}))[0] == 400)

    # ---------- O mesmo percurso nas três ----------
    falsas = {"kraken": k, "bitstamp": b, "hyperliquid": h}
    for i, f in falsas.items():
        abertas = lambda: [o for o in f.ordens.values() if not o.get("filha")]
        async def pos(moeda="SOL"):
            return next((x for x in (await p("GET", "/conta"))[1]["posicoes"] if x["corretora"] == i and x["moeda"] == moeda), None)
        e, j, _ = await p("POST", "/ordens", {**ordem, "corretora": i})
        ver(f"{i}: abrir long", e == 200 and j["entrada"] == 100 and "aviso" not in j, j)
        x = await pos()
        ver(f"{i}: posição com stop e alvo", x and x["lado"] == "long" and abs(x["qtd"] - 5) < 0.11 and x["alav"] == 5 and abs(x["stop"] - 97) < 0.005 and x["alvo"] == 110 and "saidas" not in x, x)
        ver(f"{i}: margem isolada a 5x", f.alav == {next(iter(f.alav)): 5}, f.alav)
        ver(f"{i}: contrária recusada", "Já tens um long" in (await p("POST", "/ordens", {**ordem, "corretora": i, "lado": "short", "stop": 103, "alvo": None}))[1]["detail"])
        antes = x["qtd"]
        await p("POST", "/posicoes/fechar", {"corretora": i, "moeda": "SOL", "fracao": 0.5})
        x = await pos()
        ver(f"{i}: fechar metade", abs(x["qtd"] / antes - 0.5) < 0.03, x)
        ver(f"{i}: stop e alvo sem repetidos depois de fechar metade", len(abertas()) == 2 and abs(x["stop"] - 97) < 0.005 and x["alvo"] == 110, abertas())
        await p("POST", "/posicoes/ajustar", {"corretora": i, "moeda": "SOL", "stop": 99.5})
        x = await pos()
        ver(f"{i}: mudar só o stop", x["stop"] == 99.5 and x["alvo"] == 110 and len(abertas()) == 2, (x, abertas()))
        await p("POST", "/posicoes/ajustar", {"corretora": i, "moeda": "SOL", "alvo": None})
        x = await pos()
        ver(f"{i}: tirar o alvo", x["stop"] == 99.5 and x["alvo"] is None and len(abertas()) == 1, (x, abertas()))
        # O mesmo pedido duas vezes só abre uma
        q0 = (await pos())["qtd"]
        rep = {**ordem, "corretora": i, "valor": 100, "stop": None, "alvo": None, "pedido": f"repetido-{i}"}
        rs = await asyncio.gather(p("POST", "/ordens", rep), p("POST", "/ordens", rep))
        x = await pos()
        ver(f"{i}: toque duplo no botão", all(r[0] == 200 for r in rs) and abs(x["qtd"] - q0 - 1) < 0.11, (q0, x["qtd"]))
        e, j, _ = await p("POST", "/posicoes/fechar", {"corretora": i, "moeda": "SOL", "fracao": 1})
        ver(f"{i}: fechar tudo limpa os stops", e == 200 and j["resta"] == 0 and not f.pos and not f.ordens, (j, f.pos, f.ordens))
        # Stop que falha
        f.falhar_stop = 1
        e, j, _ = await p("POST", "/ordens", {**ordem, "corretora": i})
        ver(f"{i}: stop falha uma vez e fica à segunda", e == 200 and "aviso" not in j and abs((await pos())["stop"] - 97) < 0.005, j)
        await p("POST", "/posicoes/fechar", {"corretora": i, "moeda": "SOL", "fracao": 1})
        f.falhar_stop = 9
        e, j, _ = await p("POST", "/ordens", {**ordem, "corretora": i})
        ver(f"{i}: avisa se o stop não ficar", e == 200 and "stop ou o alvo ainda não ficou" in j.get("aviso", ""), j)
        f.falhar_stop = 0
        await p("POST", "/posicoes/fechar", {"corretora": i, "moeda": "SOL", "fracao": 1})
        ver(f"{i}: fechar o que não existe", "já não está aberta" in (await p("POST", "/posicoes/fechar", {"corretora": i, "moeda": "SOL", "fracao": 1}))[1]["detail"])
        if i == "bitstamp":
            await asyncio.sleep(0.9)
        # Ordem limite
        e, j, _ = await p("POST", "/ordens", {**ordem, "corretora": i, "tipo": "limite", "preco": 95.123, "stop": 90, "alvo": 120, "valor": 200, "alav": 4})
        await asyncio.sleep(0.7 if i == "bitstamp" else 0)
        os_ = [o for o in (await p("GET", "/conta"))[1]["ordens"] if o["corretora"] == i]
        ver(f"{i}: ordem limite à espera", e == 200 and len(os_) == 1 and abs(os_[0]["preco"] - 95.12) < 0.011 and abs(os_[0]["valor"] - 200) < 10, (j, os_))
        await p("POST", "/ordens/cancelar", {"corretora": i, "moeda": "SOL", "id": os_[0]["id"]})
        await asyncio.sleep(0.9 if i == "bitstamp" else 0)
        ver(f"{i}: cancelar", not [o for o in (await p("GET", "/conta"))[1]["ordens"] if o["corretora"] == i], f.ordens)
        f.ordens.clear()

    # ---------- Stop de uma ordem limite (Kraken e Bitstamp) ----------
    await asyncio.sleep(4)
    ver("sem pedidos esquecidos à espera", not srv.d["espera"], srv.d["espera"])
    await p("POST", "/ordens", {**ordem, "tipo": "limite", "preco": 95, "stop": 90, "alvo": 120, "valor": 380})
    k.executar_limite(0.25)
    await asyncio.sleep(3)
    ver("kraken: stop assim que executa em parte", sorted(o["stopPrice"] for o in k.ordens.values() if o["reduceOnly"]) == [90, 120] and all(o["unfilledSize"] == 1 for o in k.ordens.values() if o["reduceOnly"]), k.ordens)
    k.executar_limite()
    await asyncio.sleep(3)
    ver("kraken: stop acompanha o resto", [o["unfilledSize"] for o in k.ordens.values()] == [4, 4], k.ordens)
    dados2 = S.Dados(pasta)
    ver("o que está à espera fica no ficheiro", isinstance(dados2.d["espera"], list) and dados2.d["corretoras"]["kraken"]["chave"] == k.CHAVE)
    await asyncio.sleep(3.5)
    ver("kraken: deixa de vigiar no fim", not srv.d["espera"], srv.d["espera"])
    await p("POST", "/posicoes/fechar", {"corretora": "kraken", "moeda": "SOL", "fracao": 1})

    await p("POST", "/ordens", {**ordem, "corretora": "bitstamp", "tipo": "limite", "preco": 95, "stop": 90, "alvo": None, "valor": 380})
    await asyncio.sleep(1)
    b.executar_limite()
    await asyncio.sleep(3)
    ver("bitstamp: stop quando a limite executa", [o["stop_price"] for o in b.ordens.values()] == ["90"], b.ordens)
    await p("POST", "/posicoes/fechar", {"corretora": "bitstamp", "moeda": "SOL", "fracao": 1})
    ver("bitstamp: tudo limpo", not b.ordens and not b.pos, (b.ordens, b.pos))

    # ---------- Ordens limite que só fecham ----------
    ver("a versão do servidor, que a app compara como um número", (await p("GET", "/estado"))[1]["versao"] == S.VERSAO and float(S.VERSAO) >= 2.4)
    certo = int(datetime(2026, 12, 26, 21, 5, 0, tzinfo=timezone.utc).timestamp()) * 1000
    datas = {"2026-12-26T21:05:00.123Z": certo + 123, "2026-12-26T21:05:00.41Z": certo + 410, "2026-12-26T21:05:00.123456Z": certo + 123, "2026-12-26 21:05:00": certo,
             "2026-12-26T22:05:00+01:00": certo, "2026-12-26T16:05:00.5-0500": certo + 500, "ontem": None, "2026-13-45T00:00:00Z": None, None: None}
    ver("datas das corretoras em milissegundos", {x: C.instante(x) for x in datas} == datas, {x: C.instante(x) for x in datas})
    for i, f in falsas.items():
        def limites():  # (vende?, só fecha?, quantidade, preço) de cada ordem limite que está na corretora
            if i == "kraken":
                return [(o["side"] == "sell", o["reduceOnly"], o["unfilledSize"], o["limitPrice"]) for o in f.ordens.values() if o["orderType"] == "lmt"]
            if i == "bitstamp":
                return [(o["type"] == "1", o["reduce_only"], float(o["amount"]), float(o["price"])) for o in f.ordens.values() if o["subtype"] == "LIMIT"]
            return [(o["side"] == "A", o["reduceOnly"], float(o["sz"]), float(o["limitPx"])) for o in f.ordens.values() if not o["isTrigger"]]

        async def conta_de():
            j = (await p("GET", "/conta"))[1]
            return next((x for x in j["posicoes"] if x["corretora"] == i), None), [o for o in j["ordens"] if o["corretora"] == i]
        fl = {"corretora": i, "moeda": "SOL", "fracao": 0.5, "preco": 104.004}
        ver(f"{i}: fecho a limite sem posição", "já não está aberta" in (await p("POST", "/posicoes/fechar-limite", fl))[1]["detail"])
        await p("POST", "/ordens", {**ordem, "corretora": i})
        x, _ = await conta_de()
        q, lote = x["qtd"], 0.1 if i == "bitstamp" else 0.01
        metade = round(int(q * 0.5 / lote + 1e-6) * lote, 6)
        ver(f"{i}: parte mais pequena do que o mínimo", "mais pequena do que o mínimo" in (await p("POST", "/posicoes/fechar-limite", {**fl, "fracao": 0.0005}))[1]["detail"] and not limites())
        if i == "bitstamp":  # a lista de ordens da Bitstamp fica parada como está agora, sem a ordem nova
            b.cache, b.lista, b.lista_t = 30, [dict(o) for o in b.ordens.values()], time.time()
        e, j, _ = await p("POST", "/posicoes/fechar-limite", fl)
        ver(f"{i}: fecho a limite aceite", e == 200 and isinstance(j.get("ordem"), str) and j["ordem"], j)
        ver(f"{i}: na corretora é uma venda limite que só reduz", limites() == [(True, True, metade, 104.0)], (limites(), metade))
        x, os_ = await conta_de()
        o = os_[0] if os_ else {}
        ver(f"{i}: aparece logo na conta como ordem de fecho", len(os_) == 1 and o["tipo"] == "fecho" and o["id"] == j["ordem"] and o["moeda"] == "SOL" and o["lado"] == "long"
            and abs(o["preco"] - 104) < 1e-9 and abs(o["qtd"] - metade) < 1e-9 and abs(o.get("criada", 0) - time.time() * 1000) < 60000 and "qtd_mercado" not in o and "valor" not in o, os_)
        if i == "bitstamp":
            ver("bitstamp: mostra a ordem nova mesmo com a lista dela atrasada", all(str(o["id"]) != j["ordem"] for o in b.lista) and len(b.lista) == 2, b.lista)
            b.cache, b.lista_t = 0.6, 0
        elif i == "kraken":
            ver("kraken: o pedido vai como identificação da ordem", [o["cliOrdId"] for o in k.ordens.values() if o["orderType"] == "lmt"] == [f"pedido-{n:06d}"], k.ordens)
        ver(f"{i}: o stop e o alvo não mudam", abs(x["stop"] - 97) < 0.005 and x["alvo"] == 110 and abs(x["qtd"] - q) < 1e-9, x)
        e, j, _ = await p("POST", "/posicoes/fechar-limite", {**fl, "fracao": 0.75})
        ver(f"{i}: juntas não passam da posição", e == 400 and "Já tens ordens para fechar" in j["detail"] and "só dá para pôr mais" in j["detail"] and len(limites()) == 1, j)
        e, j, _ = await p("POST", "/posicoes/fechar-limite", {**fl, "preco": 99})
        ver(f"{i}: preço do lado errado", e == 400 and "acima do atual (" in j["detail"] and "A mercado" in j["detail"] and len(limites()) == 1, j)
        for mau in ({"fracao": 0}, {"fracao": 1.5}, {"fracao": "0.5"}, {"preco": -1}, {"preco": "104"}, {"preco": None}, {"pedido": "x"}, {"moeda": "NAOEXISTE"}, {"corretora": "outra"}):
            ver(f"{i}: fecho a limite inválido {mau}", (await p("POST", "/posicoes/fechar-limite", {**fl, "fracao": 0.25, **mau}))[0] == 400 and len(limites()) == 1)
        rep = {**fl, "fracao": 0.25, "preco": 106, "pedido": f"fecho-repetido-{i}"}
        rs = await asyncio.gather(p("POST", "/posicoes/fechar-limite", rep), p("POST", "/posicoes/fechar-limite", rep))
        ver(f"{i}: toque duplo só põe uma ordem de fecho", all(r[0] == 200 for r in rs) and rs[0][1] == rs[1][1] and len(limites()) == 2, (rs, limites()))
        _, os_ = await conta_de()
        ver(f"{i}: duas ordens de fecho na conta", sorted(o["preco"] for o in os_) == [104, 106] and all(o["tipo"] == "fecho" for o in os_), os_)
        e, _, _ = await p("POST", "/ordens/cancelar", {"corretora": i, "moeda": "SOL", "id": rs[0][1]["ordem"]})
        _, os_ = await conta_de()
        ver(f"{i}: cancelar uma ordem de fecho", e == 200 and [o["preco"] for o in os_] == [104] and [x[3] for x in limites()] == [104.0], (os_, limites()))
        # A ordem executa: a posição fica mais pequena e a ordem sai da lista
        f.executar_limite()
        await asyncio.sleep(0.9 if i == "bitstamp" else 0)
        x, os_ = await conta_de()
        ver(f"{i}: quando executa, a posição encolhe", abs(x["qtd"] - (q - metade)) < 1e-6 and not os_ and abs(x["stop"] - 97) < 0.005 and x["alvo"] == 110, (x, os_))
        # Fechar tudo a mercado leva as ordens de fecho que estavam postas
        e, j, _ = await p("POST", "/posicoes/fechar-limite", {**fl, "fracao": 1, "preco": 108})
        ver(f"{i}: fecho a limite do que resta", e == 200 and [abs(y[2] - (q - metade)) < 1e-6 for y in limites()] == [True], (j, limites()))
        e, j, _ = await p("POST", "/posicoes/fechar", {"corretora": i, "moeda": "SOL", "fracao": 1})
        ver(f"{i}: fechar tudo a mercado tira as ordens de fecho", e == 200 and not f.pos and not f.ordens, (f.pos, f.ordens))
        await asyncio.sleep(0.9 if i == "bitstamp" else 0)
        # Num short é uma compra, abaixo do preço
        await p("POST", "/ordens", {**ordem, "corretora": i, "lado": "short", "stop": 103, "alvo": None})
        x, _ = await conta_de()
        e, j, _ = await p("POST", "/posicoes/fechar-limite", {**fl, "fracao": 1, "preco": 101})
        ver(f"{i}: num short o preço tem de ficar abaixo", e == 400 and "abaixo do atual (" in j["detail"] and not limites(), j)
        # Se a corretora ficasse com a ordem sem a marca de só reduzir, depois de a posição fechar abria uma ao contrário
        f.esquece_reduz = True
        e, j, _ = await p("POST", "/posicoes/fechar-limite", {**fl, "preco": 95})
        await asyncio.sleep(1.2 if i == "bitstamp" else 0)
        _, os_ = await conta_de()
        await asyncio.sleep(0.3)
        ver(f"{i}: ordem que a corretora não mostra como só de fecho é cancelada", e == 200 and not os_ and not limites() and not srv.a_tirar, (j, os_, limites()))
        if i == "bitstamp":
            b.diz_reduz = True
            e, j, _ = await p("POST", "/posicoes/fechar-limite", {**fl, "preco": 95})
            ver("bitstamp: se a resposta disser que não ficou a só fechar, a ordem não fica", e == 400 and "só fechar" in j["detail"] and not limites(), (j, limites()))
            b.diz_reduz = False
            await asyncio.sleep(0.9)
        f.esquece_reduz = False
        e, j, _ = await p("POST", "/posicoes/fechar-limite", {**fl, "fracao": 1, "preco": 96})
        _, os_ = await conta_de()
        ver(f"{i}: fechar um short é uma compra que só reduz", e == 200 and [y[:2] + y[3:] for y in limites()] == [(False, True, 96.0)] and abs(limites()[0][2] - x["qtd"]) < 1e-6
            and len(os_) == 1 and os_[0]["lado"] == "short" and os_[0]["tipo"] == "fecho", (j, limites(), os_))
        # A posição desaparece na corretora (saiu no stop): a ordem de fecho deixa de se mostrar e é cancelada sem a app pedir nada
        guardada = dict(f.pos)
        f.pos.clear()
        _, os_ = await conta_de()
        ver(f"{i}: ordem de fecho sem posição não se mostra", not os_ and len(limites()) == 1, (os_, limites()))
        if i == "bitstamp":
            # Se a posição voltar a aparecer a tempo (foi só uma leitura atrasada), a ordem fica onde estava
            await asyncio.sleep(0.5)
            f.pos.update(guardada)
            await asyncio.sleep(2.2)
            _, os_ = await conta_de()
            ver("bitstamp: uma falha passageira não cancela a ordem de fecho", len(limites()) == 1 and len(os_) == 1, (limites(), os_))
            f.pos.clear()
        await asyncio.sleep(2.8)
        ver(f"{i}: ordem de fecho sem posição é cancelada sozinha", not limites() and len(f.ordens) == 1, f.ordens)
        ver(f"{i}: e ninguém mexeu no stop", all("stop" in str(o.get("orderType", o.get("subtype", ""))).lower() for o in f.ordens.values()), f.ordens)
        f.ordens.clear()
        await asyncio.sleep(0.9 if i == "bitstamp" else 0)
    await asyncio.sleep(2.2)
    ver("sem ordens de fecho, a ronda deixa de ir às corretoras", not srv.com_fechos and not srv.orfas and not srv.a_tirar, (srv.com_fechos, srv.orfas, srv.a_tirar))
    antes = len(k.registo), len(b.registo), h.leituras
    await asyncio.sleep(1)
    ver("e deixa mesmo de fazer pedidos", antes == (len(k.registo), len(b.registo), h.leituras), antes)
    # Depois de fechar uma parte a mercado, as ordens de fecho podem ficar maiores do que a posição: não se põem mais
    fl = {"corretora": "kraken", "moeda": "SOL", "fracao": 0.5, "preco": 104}
    await p("POST", "/ordens", ordem)
    await p("POST", "/posicoes/fechar-limite", fl)
    await p("POST", "/posicoes/fechar", {"corretora": "kraken", "moeda": "SOL", "fracao": 0.75})
    e, j, _ = await p("POST", "/posicoes/fechar-limite", {**fl, "fracao": 0.1})
    ver("ordens de fecho que já cobrem a posição toda", e == 400 and "esta posição toda" in j["detail"] and len([o for o in k.ordens.values() if o["orderType"] == "lmt"]) == 1, j)
    # Uma ordem de entrada ao lado de uma de fecho: cada uma aparece como o que é, e fechar a posição não leva a de entrada
    e, j, _ = await p("POST", "/ordens", {**ordem, "tipo": "limite", "preco": 95, "stop": None, "alvo": None, "valor": 100})
    os_ = (await p("GET", "/conta"))[1]["ordens"]
    entrada = next((o for o in os_ if o["id"] == j.get("ordem")), {})
    ver("ordem de entrada e ordem de fecho lado a lado", len(os_) == 2 and "tipo" not in entrada and entrada.get("lado") == "long" and abs(entrada.get("valor", 0) - 100) < 5
        and [o["preco"] for o in os_ if o.get("tipo") == "fecho"] == [104], os_)
    await p("POST", "/posicoes/fechar", {"corretora": "kraken", "moeda": "SOL", "fracao": 1})
    ver("fechar a posição deixa a ordem de entrada", [o["limitPrice"] for o in k.ordens.values()] == [95.0] and not k.pos, k.ordens)
    await p("POST", "/ordens/cancelar", {"corretora": "kraken", "moeda": "SOL", "id": j["ordem"]})
    ver("kraken: fica tudo limpo outra vez", not k.pos and not k.ordens, (k.pos, k.ordens))
    # Uma posição mais pequena do que o mínimo da corretora: uma parte não dá, mas toda vai (quem decide é a corretora)
    b.pos["solusd-perp"] = {"q": 0.05, "px": 100.0, "alav": 5}
    fl = {"corretora": "bitstamp", "moeda": "SOL", "fracao": 0.5, "preco": 104}
    e, j, _ = await p("POST", "/posicoes/fechar-limite", fl)
    e2, j2, _ = await p("POST", "/posicoes/fechar-limite", {**fl, "fracao": 1})
    ver("bitstamp: resto de posição abaixo do mínimo", e == 400 and "mínimo" in j["detail"] and e2 == 200 and [o["amount"] for o in b.ordens.values()] == ["0.05"], (j, j2, b.ordens))
    b.pos.clear(); b.ordens.clear()
    await asyncio.sleep(2.5)

    # ---------- Stops parciais ----------
    for i, f in falsas.items():
        S_ = {"kraken": "PF_SOLUSD", "bitstamp": "solusd-perp", "hyperliquid": "SOL"}[i]
        assentar = lambda: asyncio.sleep(0.9 if i == "bitstamp" else 0)

        async def ver_conta():
            j = (await p("GET", "/conta"))[1]
            return next((x for x in j["posicoes"] if x["corretora"] == i), None), sorted(((o["tipo"], o["preco"], o["qtd"], o["id"]) for o in j["ordens"] if o["corretora"] == i), key=lambda o: o[1])
        sp = {"corretora": i, "moeda": "SOL", "fracao": 0.5, "preco": 98}
        ver(f"{i}: stop parcial sem posição", "já não está aberta" in (await p("POST", "/posicoes/stop-parcial", sp))[1]["detail"])
        await p("POST", "/ordens", {**ordem, "corretora": i}); await assentar()
        x, _ = await ver_conta(); q, lote = x["qtd"], 0.1 if i == "bitstamp" else 0.01; metade = round(int(q * 0.5 / lote + 1e-6) * lote, 6)
        e, j, _ = await p("POST", "/posicoes/stop-parcial", sp)
        x, os_ = await ver_conta()
        ver(f"{i}: stop parcial aceite, à parte do stop da posição", e == 200 and len(os_) == 1 and os_[0][0] == "stop" and abs(os_[0][1] - 98) < 1e-6 and abs(os_[0][2] - metade) < 1e-9 and os_[0][3] == j["ordem"] and abs(x["stop"] - 97) < 0.005 and x["alvo"] == 110, (j, x, os_))
        e, j, _ = await p("POST", "/posicoes/stop-parcial", {**sp, "preco": 101})
        ver(f"{i}: do lado errado do preço", e == 400 and "abaixo do preço atual (" in j["detail"], j)
        e, j, _ = await p("POST", "/posicoes/stop-parcial", {**sp, "fracao": 0.75, "preco": 96})
        ver(f"{i}: juntos não passam da posição", e == 400 and "Já tens stops parciais para" in j["detail"] and "só dá para pôr mais" in j["detail"], j)
        rep = {**sp, "fracao": 0.25, "preco": 99, "pedido": f"stop-repetido-{i}"}
        rs = await asyncio.gather(p("POST", "/posicoes/stop-parcial", rep), p("POST", "/posicoes/stop-parcial", rep)); await assentar()
        x, os_ = await ver_conta(); ver(f"{i}: toque duplo só põe um", all(r[0] == 200 for r in rs) and rs[0][1] == rs[1][1] and [o[1] for o in os_] == [98, 99], (rs, os_))
        # Um alvo parcial conta à parte: 100 % em stops não impede 50 % em alvos
        e, j, _ = await p("POST", "/posicoes/fechar-limite", {**sp, "preco": 104}); await assentar(); _, os_ = await ver_conta(); ver(f"{i}: alvos e stops parciais contam à parte", e == 200 and [o[0] for o in os_] == ["stop", "stop", "fecho"], (j, os_))
        # Mudar o stop da posição não mexe nos parciais, nem fechar uma parte a mercado
        e, _, _ = await p("POST", "/posicoes/ajustar", {"corretora": i, "moeda": "SOL", "stop": 96}); await assentar(); x, os_ = await ver_conta()
        ver(f"{i}: mudar o stop da posição deixa os parciais", e == 200 and abs(x["stop"] - 96) < 0.005 and x["alvo"] == 110 and [o[1] for o in os_] == [98, 99, 104], (x, os_))
        e, _, _ = await p("POST", "/ordens/cancelar", {"corretora": i, "moeda": "SOL", "id": os_[2][3]}); await assentar(); _, os_ = await ver_conta(); ver(f"{i}: cancelar o alvo parcial deixa os stops", e == 200 and [o[1] for o in os_] == [98, 99], os_)
        # O preço chega ao primeiro: fecha essa parte, e o resto fica como estava
        f.disparar(S_, 98.5); await assentar(); x, os_ = await ver_conta(); quarto = round(int(q * 0.25 / lote + 1e-6) * lote, 6)
        ver(f"{i}: quando dispara, fecha só a parte dele", abs(x["qtd"] - (q - quarto)) < 1e-6 and [o[1] for o in os_] == [98] and abs(x["stop"] - 96) < 0.005, (x, os_))
        # Num short é ao contrário, e fechar tudo leva os parciais
        e, _, _ = await p("POST", "/posicoes/fechar", {"corretora": i, "moeda": "SOL", "fracao": 1}); ver(f"{i}: fechar tudo tira os stops parciais", e == 200 and not f.pos and not f.ordens, f.ordens); await assentar()
        await p("POST", "/ordens", {**ordem, "corretora": i, "lado": "short", "stop": 103, "alvo": None}); await assentar()
        e, j, _ = await p("POST", "/posicoes/stop-parcial", {**sp, "preco": 98}); ver(f"{i}: num short, o stop fica acima", e == 400 and "acima do preço atual (" in j["detail"], j)
        e, j, _ = await p("POST", "/posicoes/stop-parcial", {**sp, "preco": 102}); await assentar(); x, os_ = await ver_conta(); ver(f"{i}: stop parcial de um short", e == 200 and [(o[0], o[1]) for o in os_] == [("stop", 102)] and abs(x["stop"] - 103) < 0.005, (j, x, os_))
        # Sem posição (saiu no stop da corretora), o parcial deixa de se mostrar e cancela-se sozinho: mais tarde fechava uma posição nova
        f.pos.clear(); _, os_ = await ver_conta(); await asyncio.sleep(2.6); ver(f"{i}: stop parcial sem posição é cancelado sem a app pedir", not os_ and not any(float(o.get("stopPrice") or o.get("stop_price") or o.get("triggerPx") or 0) == 102 for o in f.ordens.values()), (os_, f.ordens)); f.ordens.clear(); await assentar()
        # Se a corretora não o puser a só reduzir, não fica
        await p("POST", "/ordens", {**ordem, "corretora": i, "stop": None, "alvo": None}); await assentar(); f.esquece_reduz = True
        e, j, _ = await p("POST", "/posicoes/stop-parcial", sp); await assentar(); await ver_conta(); await asyncio.sleep(0.4 if i != "bitstamp" else 1.2); await ver_conta(); await asyncio.sleep(0.4)
        ver(f"{i}: stop parcial que a corretora não mostra como só de fecho é cancelado", not f.ordens, f.ordens); f.esquece_reduz = False; await p("POST", "/posicoes/fechar", {"corretora": i, "moeda": "SOL", "fracao": 1}); f.ordens.clear(); await assentar()

    # ---------- Moedas em milhares e conta unificada ----------
    e, j, _ = await p("POST", "/ordens", {**ordem, "corretora": "hyperliquid", "moeda": "PEPE", "valor": 300, "stop": 0.0000095, "alvo": 0.000012})
    x = next(x for x in (await p("GET", "/conta"))[1]["posicoes"] if x["moeda"] == "PEPE")
    ver("kPEPE convertido para PEPE", abs(x["qtd"] - 3e7) < 2000 and abs(x["entrada"] - 1e-5) < 1e-12 and abs(x["stop"] - 9.5e-6) < 1e-12, x)
    e, j, _ = await p("POST", "/posicoes/fechar-limite", {"corretora": "hyperliquid", "moeda": "PEPE", "fracao": 0.5, "preco": 0.0000112})
    na_h = [(o["sz"], o["limitPx"], o["side"]) for o in h.ordens.values() if not o["isTrigger"]]
    o = next((o for o in (await p("GET", "/conta"))[1]["ordens"] if o.get("tipo") == "fecho"), {})
    ver("fecho a limite de PEPE vai em kPEPE e volta em PEPE", e == 200 and na_h == [("15000", "0.0112", "A")] and abs(o.get("qtd", 0) - 1.5e7) < 1 and abs(o.get("preco", 0) - 1.12e-5) < 1e-12, (j, na_h, o))
    e, j, _ = await p("POST", "/posicoes/fechar-limite", {"corretora": "hyperliquid", "moeda": "PEPE", "fracao": 0.25, "preco": 0.0000099})
    ver("o preço atual de PEPE aparece em PEPE na recusa", e == 400 and "acima do atual (0.00001)" in j["detail"], j)
    h.modo = "unifiedAccount"; srv.ligadas["hyperliquid"]._modo_t = 0
    j = (await p("GET", "/conta"))[1]
    ver("conta unificada da Hyperliquid", j["saldos"]["hyperliquid"] == {"total": 778.5, "livre": 700}, j["saldos"])
    ver("mínimo da corretora", "mínimo" in (await p("POST", "/ordens", {**ordem, "corretora": "bitstamp", "valor": 5}))[1]["detail"])
    ver("margem que não chega", "margem livre" in (await p("POST", "/ordens", {**ordem, "valor": 1000, "alav": 1, "moeda": "BTC", "stop": None, "alvo": None}))[1].get("detail", "") or k.saldo >= 1000)
    k.saldo = 10
    ver("Kraken explica a recusa", "não tens margem livre" in (await p("POST", "/ordens", {**ordem, "stop": None, "alvo": None}))[1]["detail"])

    # ---------- Pedidos estranhos ----------
    maus = []
    for m, rota, c in (("POST", "/ordens", {**ordem, "corretora": "hyperliquid"}), ("POST", "/ordens/cancelar", {"corretora": "kraken", "moeda": "SOL", "id": "x"}), ("POST", "/posicoes/fechar", {"corretora": "kraken", "moeda": "SOL", "fracao": 0.5}),
                       ("POST", "/posicoes/ajustar", {"corretora": "kraken", "moeda": "SOL", "stop": 90}), ("POST", "/posicoes/stop-parcial", {"corretora": "kraken", "moeda": "SOL", "fracao": 0.5, "preco": 90}),
                       ("PUT", "/limites", {"ordem": 50}), ("POST", "/bot/confirmar", {"hora": 1, "sem": ["A"]}), ("POST", "/bot/vender", {"id": "x"}), ("PUT", "/bot/avisos", {"endpoint": "https://fcm.googleapis.com/x", "keys": {"p256dh": "AA", "auth": "AA"}})):
        for k_ in c:
            for mau in ([], {}, [[1]], {"a": 1}, True, -1, 1e308, "x" * 300, "\u0000"):
                n += 1; r = await cli.request(m, "/api" + rota, json={**c, "pedido": f"estranho-{n}", k_: mau}, headers={"Authorization": "Bearer senha-certa"})
                maus += [(rota, k_, str(mau)[:20], r.status)] if r.status >= 500 else []
    ver("um pedido mal feito é recusado, e não dá um erro inesperado", not maus, maus[:6])

    # ---------- Corretora em baixo ----------
    await sk.close()
    e, j, _ = await p("GET", "/conta")
    ver("uma corretora em baixo não estraga as outras", e == 200 and "kraken" in j["erros"] and "bitstamp" in j["saldos"], j["erros"])
    e, j, _ = await p("POST", "/ordens", ordem)
    ver("ordem com a corretora em baixo", e == 504 and "repetires" in j["detail"], (e, j))
    ver("desligar apaga a chave", (await p("DELETE", "/corretoras/kraken"))[0] == 200 and "kraken" not in S.Dados(pasta).d["corretoras"])
    await cli.close(); await sb.close(); await sh.close()
    print(f"{feitos - falhas} de {feitos} certos")
    sys.exit(1 if falhas else 0)


asyncio.run(principal())
