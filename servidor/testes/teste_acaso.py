"""Sessões ao acaso contra corretoras a fingir que falham: ordens, reforços, fechos, stops, saltos do preço, respostas que se perdem e o servidor a recomeçar.
No fim de cada uma, com tudo sossegado, a posição tem de ter o stop que se pediu (ou a app saber que falta), e não pode sobrar nenhuma ordem perdida.
  python testes/teste_acaso.py [corretora ou todas] [semente] [sessões]       SO=38 corre só essa sessão, e mostra o que fica na corretora a cada passo"""
import asyncio
import json
import os
import random
import sys
import tempfile
from pathlib import Path

sys.path[:0] = [str(Path(__file__).resolve().parent.parent), str(Path(__file__).resolve().parent)]
import corretoras as C
import servidor as S
from aiohttp.test_utils import TestClient, TestServer
from eth_account import Account
from falsas import BitstampFalsa, HyperliquidFalsa, KrakenFalsa

DEPRESSA = 0.12


class Rapido:
    """O asyncio de sempre, com as esperas mais curtas"""
    def __getattr__(self, k):
        return getattr(asyncio, k)

    @staticmethod
    async def sleep(s):
        await asyncio.sleep(s * DEPRESSA)


CHAVES = {"kraken": "PF_SOLUSD", "bitstamp": "solusd-perp", "hyperliquid": "SOL"}


async def correr(i, semente, sessoes):
    dono, agente = Account.create(), Account.create()
    f = {"kraken": KrakenFalsa, "bitstamp": BitstampFalsa}[i]() if i != "hyperliquid" else HyperliquidFalsa(dono.address, agente.address)
    s = TestServer(f.app()); await s.start_server(); base = str(s.make_url("")).rstrip("/")
    C.Kraken.BASE = C.Bitstamp.BASE = C.Bitstamp.BASE_TESTE = C.Hyperliquid.BASE = C.Hyperliquid.BASE_TESTE = base
    if i == "bitstamp":
        f.cache, C.Bitstamp.ATRASO = 0, 0.3
    S.Servidor.ESPERA, S.Servidor.ORFA, S.Servidor.RONDA, S.Servidor.DESISTE, S.Servidor.SUMIU = 1.5, 1.2, 2.5, 5, 1; C.Hyperliquid.RITMO = 2
    C.asyncio = S.asyncio = Rapido()
    pasta = tempfile.mkdtemp(); d = S.Dados(pasta); d.d["senha"] = S.resumo("senha-certa"); d.d["limites"]["ordem"] = 1000; d.gravar()
    atual, n, chave = {}, 0, CHAVES[i]

    async def ligar_servidor():
        if atual:
            await atual["cli"].close()
        atual["srv"] = S.Servidor(S.Dados(pasta)); atual["cli"] = TestClient(TestServer(atual["srv"].app())); await atual["cli"].start_server()

    async def p(metodo, rota, corpo=None):
        nonlocal n
        if metodo == "POST":
            n += 1; corpo = {**corpo, "pedido": f"pedido-{semente}-{n:06d}"}
        r = await atual["cli"].request(metodo, "/api" + rota, json=corpo, headers={"Authorization": "Bearer senha-certa"})
        return r.status, await r.json()

    await ligar_servidor()
    cred = {"kraken": {"chave": KrakenFalsa.CHAVE, "segredo": KrakenFalsa.SEGREDO, "ambiente": "real"}, "bitstamp": {"chave": BitstampFalsa.CHAVE, "segredo": BitstampFalsa.SEGREDO, "ambiente": "teste"},
            "hyperliquid": {"endereco": dono.address, "segredo": agente.key.hex(), "ambiente": "teste"}}[i]
    assert (await p("PUT", f"/corretoras/{i}", cred))[0] == 200
    # Cada entrada a mercado que a corretora executou
    entradas, antes_de = [], f.executar
    f.executar = lambda s_, compra, q, px, reduz: (entradas.append(q) if not reduz else None, antes_de(s_, compra, q, px, reduz))[1]
    maus = 0
    so = os.environ.get("SO")
    for k in [int(so)] if so else range(sessoes):
        R = random.Random(semente * 100003 + k); passos = []; erros = []
        f.corta, f.falhar_stop, f.parcial, f.falhar_cancelar, f.em_baixo, f.PX[chave] = [], 0, 1.0, 0, False, 100.0
        f.pos.clear(); f.ordens.clear(); atual["srv"].d.update(espera=[], limpar=[], avisos=[], stops={}); atual["srv"].com_fechos.add(i); await asyncio.sleep(0.05)
        aceita, alvos, limites = {None}, {None}, set()  # que stops e que alvos podem lá estar, e os stops das ordens limite à espera
        perdidos = [set(), set()]  # os de ordens a mercado de que não veio resposta: podem ainda entrar, e o servidor põe-nos se a posição crescer
        qtd = lambda: f.pos[chave]["q"] if chave in f.pos else 0.0

        def ha(ordem):  # as ordens que só fecham
            return ordem.get("reduceOnly") or ordem.get("reduce_only")
        for _ in range(R.randint(5, 14)):
            px, x = f.PX[chave], R.random()
            if R.random() < 0.22: f.corta = [R.choice([None, "antes", "depois", "pagina"]) for _ in range(R.randint(1, 3))]
            if R.random() < 0.1: f.falhar_stop = R.choice([1, 2, 4, 12])
            if R.random() < 0.08: f.falhar_cancelar = R.randint(1, 2)
            lado = ("long" if qtd() > 0 else "short") if qtd() else R.choice(["long", "short"]); s_ = 1 if lado == "long" else -1; antes, tinha = len(entradas), qtd()
            stop = round(px * (1 - s_ * R.choice([0.015, 0.03, 0.05])), 2); alvo = round(px * (1 + s_ * R.choice([0.02, 0.05])), 2) if R.random() < 0.5 else None
            if x < 0.3:
                st = stop if R.random() < 0.75 else None
                e, j = await p("POST", "/ordens", {"corretora": i, "moeda": "SOL", "lado": lado, "tipo": "mercado", "valor": R.choice([200, 300, 500]), "alav": 3, "stop": st, "alvo": alvo, "visto": px})
                passos.append(f"abre {lado} stop {st} alvo {alvo} {e} {'' if e == 200 else j['detail'][:50]}")
                if len(entradas) - antes > 1: erros.append(f"uma ordem entrou {len(entradas) - antes} vezes")
                # Numa posição nova contam os da ordem, mesmo que não os tenha; num reforço, os que ela não trouxer ficam como estavam
                quer_stop, quer_alvo = {st} if st or not tinha else aceita, {alvo} if alvo or not tinha else alvos
                aceita, alvos = (quer_stop, quer_alvo) if e == 200 else (aceita | quer_stop, alvos | quer_alvo)
                if e == 200: perdidos = [set(), set()]
                elif "não aparece" in j["detail"]: perdidos[0].add(st); perdidos[1].add(alvo)
            elif x < 0.4:
                pr = round(px * (1 - s_ * R.choice([0.006, 0.01])), 2); st = round(pr * (1 - s_ * 0.03), 2)
                e, j = await p("POST", "/ordens", {"corretora": i, "moeda": "SOL", "lado": lado, "tipo": "limite", "preco": pr, "valor": 300, "alav": 3, "stop": st, "alvo": None}); passos.append(f"limite {lado} a {pr} stop {st} {e}"); limites.add(st)
            elif x < 0.5:
                parte = R.choice([0.4, 1.0]); f.executar_limite(parte); passos.append(f"executa limites {parte}")
                nova = not tinha or tinha * qtd() < 0  # uma posição que passa de short a long é outra
                if limites and len(entradas) > antes: aceita, alvos = (set(limites), {None}) if nova else (aceita | limites, alvos)
                if parte == 1: limites = set()
            elif x < 0.62 and tinha:
                fr = R.choice([0.5, 1]); f.parcial = R.choice([1.0, 1.0, 1.0, 0.6]); e, j = await p("POST", "/posicoes/fechar", {"corretora": i, "moeda": "SOL", "fracao": fr}); f.parcial = 1.0; passos.append(f"fecha {fr} {e} {j.get('resta', j.get('detail', ''))}")
                if e == 200 and abs(abs(qtd()) - j["resta"]) > 0.011: erros.append(f"diz que restam {j['resta']}, e são {qtd()}")
            elif x < 0.72 and tinha:
                e, j = await p("POST", "/posicoes/ajustar", {"corretora": i, "moeda": "SOL", "stop": stop}); passos.append(f"ajusta {stop} {e} {'' if e == 200 else j['detail'][:60]}"); aceita = {stop} if e == 200 else aceita | {stop}
            elif x < 0.78 and tinha:
                rota, pr = R.choice([("stop-parcial", round(px * (1 - s_ * 0.01), 2)), ("fechar-limite", round(px * (1 + s_ * 0.01), 2))]); e, j = await p("POST", f"/posicoes/{rota}", {"corretora": i, "moeda": "SOL", "fracao": 0.4, "preco": pr}); passos.append(f"{rota} {pr} {e}")
            elif x < 0.95:
                f.PX[chave] = round(px * (1 + R.choice([1, -1]) * R.choice([0.002, 0.006, 0.012, 0.035])), 2); f.disparar(chave, f.PX[chave]); passos.append(f"preço {f.PX[chave]}{'' if qtd() or not tinha else ' (saiu)'}")
            else: await ligar_servidor(); passos.append("servidor recomeça")
            if not qtd(): aceita, alvos = {None}, {None}
            if so: print("  ", passos[-1] if passos else "", "|", round(qtd(), 4), [(o.get("orderType") or o.get("subtype"), o.get("stopPrice") or o.get("stop_price") or o.get("triggerPx") or o.get("limitPx"), o.get("unfilledSize") or o.get("amount") or o.get("sz"), "filha" if o.get("filha") else "") for o in f.ordens.values()], "à espera:", [(e["tipo"], e["stop"], round(e["qtd"], 3), e.get("falhas")) for e in atual["srv"].d["espera"]])
            await asyncio.sleep(R.choice([0, 0.02, 0.1, 0.35]))
        # ---------- Sossego ----------
        f.corta, f.falhar_stop, f.falhar_cancelar = [], 0, 0; j = {}

        async def bem():
            nonlocal j
            j = (await p("GET", "/conta"))[1]; x_ = next(iter(j["posicoes"]), None); q = abs(qtd()); m = []
            if bool(x_) != bool(q): return ["a posição que a app vê não é a da corretora"]
            if q:  # sem posição, um stop ou um alvo antigo pode lá ficar: sai quando se abrir outra
                if not j["falta"]:
                    if x_["stop"] not in aceita | perdidos[0]: m.append(f"stop a {x_['stop']}, e pediu-se {aceita}")
                    if x_["alvo"] not in alvos | perdidos[1]: m.append(f"alvo a {x_['alvo']}, e pediu-se {alvos}")
                if x_["stop"] and x_.get("cobre", 1) < 0.99: m.append(f"o stop só cobre {x_['cobre']}")
                # Um stop antigo, a outro preço, tirava a posição onde já não se quer
                parciais = {o["id"] for o in j["ordens"] if o.get("tipo") == "stop"}
                for oid, o in f.ordens.items():
                    if (o.get("orderType") in ("stop", "Stop Market") or o.get("subtype") == "STOP_LOSS") and str(oid) not in parciais and not o.get("filha") and (o.get("side") in ("sell", "A") or o.get("type") == "1") == (qtd() > 0) and abs(float(o.get("stopPrice") or o.get("stop_price") or o.get("triggerPx")) - (x_["stop"] or 0)) > 1e-6: m.append(f"ficou um stop antigo: {o}")
            if [e for e in atual["srv"].d["espera"] if e["tipo"] == "mercado"]: m.append("ficou um stop por pôr")
            m += [f"ordem que fecha sem ser só de fecho: {o}" for o in f.ordens.values() if (o.get("orderType") in ("stop", "take_profit", "Stop Market") or o.get("subtype") in ("STOP_LOSS", "TAKE_PROFIT")) and not ha(o)]
            return m
        for _ in range(90):
            m = await bem()
            if not m: break
            await asyncio.sleep(0.1)
        erros += m
        if erros:
            maus += 1; print(f"FALHOU  {i} semente {semente} sessão {k}: {erros}\n        {' > '.join(passos)}\n        posição {dict(f.pos)} ordens {json.dumps(list(f.ordens.values()))[:700]} espera {json.dumps(atual['srv'].d['espera'])[:400]}", flush=True)
    await atual["cli"].close(); await s.close()
    print(f"{i}: {sessoes - maus} de {sessoes} sessões certas", flush=True)
    return maus


if __name__ == "__main__":
    import logging
    logging.disable(logging.CRITICAL)
    quais = [sys.argv[1]] if len(sys.argv) > 1 and sys.argv[1] in CHAVES else list(CHAVES)
    semente, sessoes = int(sys.argv[2]) if len(sys.argv) > 2 else 1, int(sys.argv[3]) if len(sys.argv) > 3 else 40
    sys.exit(1 if sum(asyncio.run(correr(i, semente, sessoes)) for i in quais) else 0)
