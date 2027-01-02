"""Sessões ao acaso só com ordens limite e o que se cruza com elas: com e sem stop e alvo, canceladas, a executar em parte, várias na mesma volta, falhas de luz a meio de um pedido, a
chave trocada, fechos feitos no site. A corretora executa-as pelo caminho do preço, e um modelo diz que stop e que alvo a posição devia ter no fim. Nasceu da revisão de janeiro de 2027.
  python testes/teste_limites.py [corretora ou todas] [semente] [sessões]       SO=12 corre só essa sessão, passo a passo       AVARIAS=0 sem avarias
Umas oito sessões em cada setecentas falham, e sabe-se porquê: quando o preço atravessa várias ordens e um stop dentro da mesma volta, o servidor não tem como saber por que ordem foi. Por
isso não corre com as outras provas (testes/correr.sh): é para se correr antes e depois de mexer em proteger_o_que_entrou ou em quem_executou, e comparar."""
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


class Praca:
    """A corretora a executar: limites e gatilhos, pela ordem por que o preço os encontra. Guarda o que a posição devia ter (stops e alvos possíveis)."""
    def __init__(self, i, f):
        self.i, self.f, self.ch, self.R = i, f, CHAVES[i], None
        self.pais, self.bilhetes = {}, {}
        self.fechar_pedido, self.erros, self.fills = 0, [], 0
        self.boa = f.executar
        f.executar = self.executar
        self.novo()

    def novo(self):
        self.S, self.A, self.bilhete, self.pais, self.bilhetes, self.erros, self.gatilho, self.diario, self.site = {None}, {None}, None, {}, {}, [], False, [], False

    def q(self): return self.f.pos.get(self.ch, {"q": 0.0})["q"]

    def executar(self, s, compra, q, px, reduz):
        antes = self.q()
        if reduz and not self.gatilho and not self.fechar_pedido and antes:
            # O servidor fechou sozinho: só pode ser por o preço já ter passado o stop ou o alvo que se quer
            s_, p = (1 if antes > 0 else -1), self.f.PX[self.ch]
            if not any(x and s_ * (p - x) <= 1e-9 for x in self.S) and not any(x and s_ * (p - x) >= -1e-9 for x in self.A):
                self.erros.append(f"fechou sozinho a {p}, com stop {self.S} e alvo {self.A}")
        r = self.boa(s, compra, q, px, reduz)
        if not r: return r
        agora = self.q()
        if not reduz and agora and antes * agora > 0 and abs(agora) < abs(antes):
            self.fills += 1  # uma ordem do outro lado só lhe tirou uma parte
        elif not reduz and agora:
            self.fills += 1
            st, al = self.bilhete or (None, None)
            nova = not antes or antes * agora < 0
            self.S, self.A = ({st} if st or nova else self.S), ({al} if al or nova else self.A)
            self.diario.append(f"   [entra {q:g} a {px} bilhete {st}/{al}: {self.S}/{self.A}]")
        elif not agora:
            self.S, self.A = {None}, {None}
        return r

    def ordens(self):
        for oid, o in list(self.f.ordens.items()):
            if self.i == "kraken":
                t = {"lmt": "limite", "stop": "stop", "take_profit": "alvo"}[o["orderType"]]
                yield oid, o, t, o["side"] == "buy", float(o.get("limitPrice") or o.get("stopPrice")), float(o["unfilledSize"]), o["reduceOnly"]
            elif self.i == "bitstamp":
                t = {"LIMIT": "limite", "STOP_LOSS": "stop", "TAKE_PROFIT": "alvo"}[o["subtype"]]
                yield oid, o, t, o["type"] == "0", float(o["price"] if t == "limite" else o["stop_price"]), float(o["amount"]), o["reduce_only"]
            else:
                t = "limite" if not o["isTrigger"] else "stop" if o["orderType"] == "Stop Market" else "alvo"
                yield oid, o, t, o["side"] == "B", float(o["limitPx"] if t == "limite" else o["triggerPx"]), float(o["sz"]), o["reduceOnly"]

    def filhas(self):
        """Na Hyperliquid, o stop agarrado a uma ordem é só dela"""
        if self.i != "hyperliquid": return
        lim = [k for k, o in self.f.ordens.items() if not o["isTrigger"]]
        for k, o in list(self.f.ordens.items()):
            if o.get("filha") and k not in self.pais:
                self.pais[k] = (max((x for x in lim if x < k), default=None), dict(o))
        for k, (pai, o) in list(self.pais.items()):
            if pai in self.f.ordens: self.f.ordens.setdefault(k, dict(o))
            elif self.f.ordens.get(k, {}).get("filha"): del self.f.ordens[k]; del self.pais[k]

    def tira(self, oid, o, q):
        k = {"kraken": "unfilledSize", "bitstamp": "amount", "hyperliquid": "sz"}[self.i]; resta = round(float(o[k]) - q, 6)
        if resta <= 1e-9:
            del self.f.ordens[oid]
            for c, (pai, x) in list(self.pais.items()):
                if pai == oid:
                    del self.pais[c]
                    if c in self.f.ordens: self.f.ordens[c]["filha"] = False  # a ordem executou toda: o stop dela passa a valer
        else: o[k] = resta if self.i == "kraken" else str(resta)

    def tique(self, parte=1.0):
        self.filhas()
        px = self.f.PX[self.ch]
        for oid, o, t, compra, p, q, reduz in sorted(self.ordens(), key=lambda x: ({"limite": 0, "stop": 1, "alvo": 2}[x[2]], (-x[4] if x[3] else x[4]) if x[2] == "limite" else 0)):
            if oid not in self.f.ordens or o.get("filha"): continue
            if t == "limite" and parte and (px <= p if compra else px >= p):
                n = (round(q * parte, 2 if self.i != "bitstamp" else 1) or q) if abs(px / p - 1) < 0.0006 else q  # só fica a meio a que o preço mal tocou
                self.bilhete = self.bilhetes.get(str(oid), (None, None)) if not reduz else None; self.gatilho = reduz
                self.executar(self.ch, compra, n, p, reduz); self.gatilho = False; self.tira(oid, o, n)
            elif t != "limite" and ((px >= p if compra else px <= p) if t == "stop" else (px <= p if compra else px >= p)):
                self.gatilho = True; self.boa_par = self.f.parcial; self.f.parcial = 1.0
                self.executar(self.ch, compra, q or abs(self.q()), px, reduz); self.f.parcial = self.boa_par; self.gatilho = False; del self.f.ordens[oid]

    def andar(self, ate, parte):
        de = self.f.PX[self.ch]; n = max(1, int(abs(ate / de - 1) / 0.002))
        for k in range(1, n + 1):
            self.f.PX[self.ch] = round(de + (ate - de) * k / n, 2); self.tique(parte)


async def correr(i, semente, quantas):
    dono, agente = Account.create(), Account.create()
    f = {"kraken": KrakenFalsa, "bitstamp": BitstampFalsa}[i]() if i != "hyperliquid" else HyperliquidFalsa(dono.address, agente.address)
    s = TestServer(f.app()); await s.start_server(); base = str(s.make_url("")).rstrip("/")
    C.Kraken.BASE = C.Bitstamp.BASE = C.Bitstamp.BASE_TESTE = C.Hyperliquid.BASE = C.Hyperliquid.BASE_TESTE = base
    if i == "bitstamp":
        f.cache, C.Bitstamp.ATRASO = 0, 0.3
    S.Servidor.ESPERA, S.Servidor.ORFA, S.Servidor.RONDA, S.Servidor.DESISTE, S.Servidor.SUMIU, S.Servidor.DUVIDA = 1.5, 1.2, 2.5, 5, 1, 1.7; C.Hyperliquid.RITMO = 2
    C.asyncio = S.asyncio = Rapido()
    pasta = tempfile.mkdtemp(); d = S.Dados(pasta); d.d["senha"] = S.resumo("senha-certa"); d.d["limites"]["ordem"] = 1000; d.gravar()
    atual, n = {"cli": None}, 0

    async def ligar_servidor():
        if atual["cli"]:
            await atual["cli"].close()
        atual["srv"] = S.Servidor(S.Dados(pasta)); atual["cli"] = TestClient(TestServer(atual["srv"].app())); await atual["cli"].start_server()

    async def manda(metodo, rota, corpo=None):
        nonlocal n
        if metodo == "POST":
            n += 1; corpo = {**corpo, "pedido": f"pedido-{semente}-{n:06d}"}
        r = await atual["cli"].request(metodo, "/api" + rota, json=corpo, headers={"Authorization": "Bearer senha-certa"})
        return r.status, await r.json()

    await ligar_servidor()
    cred = {"kraken": {"chave": KrakenFalsa.CHAVE, "segredo": KrakenFalsa.SEGREDO, "ambiente": "real"}, "bitstamp": {"chave": BitstampFalsa.CHAVE, "segredo": BitstampFalsa.SEGREDO, "ambiente": "teste"},
            "hyperliquid": {"endereco": dono.address, "segredo": agente.key.hex(), "ambiente": "teste"}}[i]
    assert (await manda("PUT", f"/corretoras/{i}", cred))[0] == 200
    pr = Praca(i, f); so = os.environ.get("SO"); maus = []

    async def relogio():
        while True:
            pr.tique(0); await asyncio.sleep(0.02)
    rel = asyncio.ensure_future(relogio())

    async def pede(m, rota, corpo=None):
        try: return await asyncio.wait_for(manda(m, rota, corpo), 60)
        except (asyncio.TimeoutError, Exception) as e: return 0, {"detail": f"{type(e).__name__}: {e}"}

    async def sem_luz():
        """A máquina apaga-se: o que não está no ficheiro perdeu-se, e o que ia a meio não continua"""
        atual["srv"].dados.gravar = lambda: None
        for x in atual["srv"].tarefas: x.cancel()
        for x in atual["srv"].pedidos.values(): x.cancel()
        try: await atual["srv"].http.close(); await atual["srv"].http_bot.close()
        except Exception: pass
        atual["cli"] = None; await ligar_servidor()

    for k in [int(so)] if so else range(quantas):
        R = pr.R = random.Random(semente * 100003 + k); passos = []; pr.novo()
        f.corta, f.falhar_stop, f.parcial, f.falhar_cancelar, f.em_baixo, f.PX[pr.ch] = [], 0, 1.0, 0, False, 100.0
        f.pos.clear(); f.ordens.clear(); atual["srv"].d.update(espera=[], limpar=[], avisos=[], stops={}); atual["srv"].dados.gravar(); atual["srv"].com_fechos.add(i); await asyncio.sleep(0.05)
        avarias = R.random() < float(os.environ.get("AVARIAS", "0.6")); sem_site = True
        for _ in range(R.randint(5, 14)):
            px, x, q0 = f.PX[pr.ch], R.random(), pr.q()
            if avarias:
                if R.random() < 0.18: f.corta = [R.choice([None, "antes", "depois", "pagina"]) for _ in range(R.randint(1, 3))]
                if R.random() < 0.08: f.falhar_stop = R.choice([1, 2, 4])
                if R.random() < 0.06: f.falhar_cancelar = R.randint(1, 2)
            s_ = (1 if q0 > 0 else -1) if q0 else R.choice([1, -1]); lado = "long" if s_ > 0 else "short"; fills = pr.fills
            stop = round(px * (1 - s_ * R.choice([0.012, 0.02, 0.035])), 2) if R.random() < 0.6 else None; alvo = round(px * (1 + s_ * R.choice([0.012, 0.03])), 2) if R.random() < 0.35 else None
            if x < 0.2:
                pr.bilhete = (stop, alvo); e, j = await pede("POST", "/ordens", {"corretora": i, "moeda": "SOL", "lado": lado, "tipo": "mercado", "valor": R.choice([200, 300, 500]), "alav": 3, "stop": stop, "alvo": alvo, "visto": px}); pr.bilhete = None
                passos.append(f"abre {lado} {stop}/{alvo} {e} {'' if e == 200 else j['detail'][:60]}")
            elif x < 0.42:
                for z in range(R.choice([1, 1, 2, 3])):  # e não com um n: é o dos pedidos, e com ele repetido o servidor responde o que já fez, sem fazer nada
                    p = round(px * (1 - s_ * 0.004 * (z + 1 + R.randint(0, 2))), 2); ha_ = {q_[4] for q_ in pr.ordens() if q_[2] == "limite"}
                    while any(abs(p - y) < 0.05 for y in ha_): p = round(p - s_ * 0.07, 2)  # a dois preços iguais não se sabe qual executa primeiro
                    st = round(p * (1 - s_ * R.choice([0.01, 0.02, 0.03])), 2) if R.random() < 0.5 else None; al = round(p * (1 + s_ * 0.025), 2) if R.random() < 0.25 else None
                    ja = {str(o) for o in f.ordens}
                    e, j = await pede("POST", "/ordens", {"corretora": i, "moeda": "SOL", "lado": lado, "tipo": "limite", "preco": p, "valor": R.choice([200, 300, 500]), "alav": 3, "stop": st, "alvo": al})
                    for oid, o, t, *_r in pr.ordens():
                        if t == "limite" and str(oid) not in ja and str(oid) not in pr.bilhetes: pr.bilhetes[str(oid)] = (st, al)
                    passos.append(f"limite {lado} a {p} {st}/{al} {e}{'' if e == 200 else ' ' + j['detail'][:60]}")
            elif x < 0.66:
                ate_ = round(px * (1 + R.choice([1, -1]) * R.choice([0.004, 0.008, 0.015, 0.03])), 2); pr.andar(ate_, R.choice([1, 1, 0.4])); passos.append(f"preço {f.PX[pr.ch]}{' (saiu)' if q0 and not pr.q() else ''}")
            elif x < 0.78 and q0:
                c = {}
                if R.random() < 0.75: c["stop"] = round(px * (1 - s_ * R.choice([0.01, 0.02, 0.03])), 2) if R.random() < 0.75 else None
                if not c or R.random() < 0.3: c["alvo"] = round(px * (1 + s_ * R.choice([0.01, 0.03])), 2) if R.random() < 0.6 else None
                if R.random() < 0.15:
                    t = asyncio.ensure_future(pede("POST", "/posicoes/ajustar", {"corretora": i, "moeda": "SOL", **c})); await asyncio.sleep(R.random() * 0.06); e = -1; t.cancel(); await sem_luz()
                else: e, j = await pede("POST", "/posicoes/ajustar", {"corretora": i, "moeda": "SOL", **c})
                if pr.q() * q0 > 0:
                    for que, conj in (("stop", "S"), ("alvo", "A")):
                        if que in c: setattr(pr, conj, {c[que]} if e == 200 and pr.fills == fills else getattr(pr, conj) | {c[que]})
                passos.append(f"ajusta {c} {e} {'(falhou a luz)' if e == -1 else '' if e == 200 else j['detail'][:70]}")
            elif x < 0.84 and q0:
                fr = R.choice([0.5, 1]); f.parcial = R.choice([1, 1, 0.6]) if avarias else 1.0; pr.fechar_pedido += 1; e, j = await pede("POST", "/posicoes/fechar", {"corretora": i, "moeda": "SOL", "fracao": fr}); pr.fechar_pedido -= 1; f.parcial = 1.0; passos.append(f"fecha {fr} {e} {j.get('resta', j.get('detail', ''))}")
            elif x < 0.9:
                lim = [(oid, o) for oid, o, t, c_, p, q, red in pr.ordens() if t == "limite" and not red]
                if lim:
                    oid, o = R.choice(lim); e, j = await pede("POST", "/ordens/cancelar", {"corretora": i, "moeda": "SOL", "id": str(oid)}); passos.append(f"cancela a limite {pr.bilhetes.get(str(oid))} {e}")
            elif x < 0.94: await ligar_servidor(); passos.append("recomeça")
            elif x < 0.97: await sem_luz(); passos.append("falha a luz")
            elif q0 and not any(e_.get("falhas") for e_ in atual["srv"].d["espera"]) and x < 0.985:
                await pede("DELETE", f"/corretoras/{i}"); e, j = await pede("PUT", f"/corretoras/{i}", cred); passos.append(f"troca a chave {e}")
            elif q0:
                pr.fechar_pedido += 1; pr.gatilho = True; pr.executar(pr.ch, q0 < 0, abs(q0) if R.random() < 0.5 else round(abs(q0) * 0.5, 1), px, True); pr.gatilho = False; pr.fechar_pedido -= 1; passos.append(f"fecha no site, ficam {pr.q():g}")
            if so or os.environ.get('MOSTRA') == str(k):
                print("  ", passos[-1] if passos else "", "|", round(pr.q(), 4), pr.S, pr.A, [(t, p, q, "filha" if o.get("filha") else "") for oid, o, t, c_, p, q, red in pr.ordens()], "à espera:", [(e_["tipo"], e_["stop"], e_["alvo"], round(e_["qtd"], 3), e_.get("falhas")) for e_ in atual["srv"].d["espera"]]); print("\n".join(pr.diario)); pr.diario.clear()
            await asyncio.sleep(R.choice([0, 0.02, 0.1, 0.35]))
        f.corta, f.falhar_stop, f.falhar_cancelar = [], 0, 0

        async def bem():
            e, j = await pede("GET", "/conta")
            if e != 200: return [f"a conta não se lê: {j}"]
            x_, q, m = next(iter(j["posicoes"]), None), pr.q(), []
            if bool(x_) != bool(q): return ["a posição que a app vê não é a da corretora"]
            if q:
                if j["falta"]: m.append(f"continua a faltar {j['falta']}")
                if x_["stop"] not in pr.S: m.append(f"stop a {x_['stop']}, e devia ser {pr.S}")
                if x_["alvo"] not in pr.A: m.append(f"alvo a {x_['alvo']}, e devia ser {pr.A}")
                if x_["stop"] and x_.get("cobre", 1) < 0.99: m.append(f"o stop só cobre {x_['cobre']}")
                parciais = {o["id"] for o in j["ordens"] if o.get("tipo") == "stop"}
                for que in ("stop", "alvo"):
                    la = [p for oid, o, t, c_, p, q_, red in pr.ordens() if t == que and not o.get("filha") and str(oid) not in parciais and c_ == (q < 0)]
                    if len(la) > 1 and len(set(la)) > 1 or (la and not x_[que]): m.append(f"{que}s na corretora: {la}")
            if [e_ for e_ in atual["srv"].d["espera"] if e_["tipo"] == "mercado"]: m.append("ficou um stop por pôr")
            return m
        for _ in range(110):
            m = await bem()
            if not m: break
            await asyncio.sleep(0.1)
        erros = pr.erros + m
        if erros:
            maus.append(k); print(f"FALHOU  {i} semente {semente} sessão {k}: {erros}\n        {' > '.join(passos)}\n        posição {pr.q():g} ordens {[(t, p, q, bool(o.get('filha'))) for oid, o, t, c_, p, q, red in pr.ordens()]} espera {json.dumps(atual["srv"].d['espera'])[:500]}", flush=True)
    rel.cancel(); await atual["cli"].close(); await s.close()
    print(f"{i}: {quantas - len(maus)} de {quantas} sessões certas{f'. Falharam: {maus}' if maus else ''}", flush=True)
    return len(maus)


if __name__ == "__main__":
    import logging
    logging.disable(logging.CRITICAL)
    quais = [sys.argv[1]] if len(sys.argv) > 1 and sys.argv[1] in CHAVES else list(CHAVES)
    semente, sessoes = int(sys.argv[2]) if len(sys.argv) > 2 else 1, int(sys.argv[3]) if len(sys.argv) > 3 else 40
    sys.exit(1 if sum(asyncio.run(correr(i, semente, sessoes)) for i in quais) else 0)
