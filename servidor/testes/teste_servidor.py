"""Testa o servidor de ponta a ponta contra corretoras a fingir.   python testes/teste_servidor.py"""
import asyncio
import os
import sys
import tempfile
import time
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
    b.cache = 0.6; C.Bitstamp.ATRASO = 0.8; S.Servidor.ESPERA = 1.5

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
        ver(f"{i}: avisa se o stop não ficar", e == 200 and "stop ou o alvo não ficou" in j.get("aviso", ""), j)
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

    # ---------- Moedas em milhares e conta unificada ----------
    e, j, _ = await p("POST", "/ordens", {**ordem, "corretora": "hyperliquid", "moeda": "PEPE", "valor": 300, "stop": 0.0000095, "alvo": 0.000012})
    x = next(x for x in (await p("GET", "/conta"))[1]["posicoes"] if x["moeda"] == "PEPE")
    ver("kPEPE convertido para PEPE", abs(x["qtd"] - 3e7) < 2000 and abs(x["entrada"] - 1e-5) < 1e-12 and abs(x["stop"] - 9.5e-6) < 1e-12, x)
    h.modo = "unifiedAccount"
    j = (await p("GET", "/conta"))[1]
    ver("conta unificada da Hyperliquid", j["saldos"]["hyperliquid"] == {"total": 778.5, "livre": 700}, j["saldos"])
    ver("mínimo da corretora", "mínimo" in (await p("POST", "/ordens", {**ordem, "corretora": "bitstamp", "valor": 5}))[1]["detail"])
    ver("margem que não chega", "margem livre" in (await p("POST", "/ordens", {**ordem, "valor": 1000, "alav": 1, "moeda": "BTC", "stop": None, "alvo": None}))[1].get("detail", "") or k.saldo >= 1000)
    k.saldo = 10
    ver("Kraken explica a recusa", "não tens margem livre" in (await p("POST", "/ordens", {**ordem, "stop": None, "alvo": None}))[1]["detail"])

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
