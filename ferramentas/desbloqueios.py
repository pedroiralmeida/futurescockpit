#!/usr/bin/env python3
"""Refaz dados/desbloqueios.json: as datas marcadas em que saem de uma vez muitas moedas novas (servidor/desbloqueios.py usa-as).

  python3 ferramentas/desbloqueios.py

Os calendários são os da DefiLlama, que os dá sem chave: um ficheiro por moeda, uns 500 MB ao todo, e por isso não é o servidor que os vai buscar. Uma moeda nova só costuma
ter o primeiro grande desbloqueio meses depois de nascer, mas as datas mudam muito: de 87 calendários com grandes desbloqueios, 59 mudaram em oito meses de 2026."""
import collections
import json
import re
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

BASE, DIA = "https://defillama-datasets.llama.fi", 86400
GRANDE, NOVA, LONGE = 0.10, 30, 550  # a parte das que já há a partir da qual conta; os dias depois de a moeda nascer em que ainda não conta; e até quantos dias à frente se vai


def pedir(url):
    for k in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "futurescockpit"}), timeout=60) as r:
                return json.load(r)
        except (OSError, ValueError) as e:
            erro = e
            time.sleep(2 * (k + 1))
    raise SystemExit(f"{url}: {erro}")


def datas(j, hoje):
    """[(dia, parte)] do que está marcado daqui para a frente: o que sai nesse dia a dividir por tudo o que já tinha saído na véspera. O que sai para a fundação ou para a
    tesouraria (noncirculating) não conta: não vai para o mercado nesse dia, e as outras páginas de desbloqueios também não o contam."""
    meta, saem, ha = j.get("metadata") or {}, collections.defaultdict(float), collections.defaultdict(float)
    for e in meta.get("events") or []:
        q = e.get("noOfTokens") or []
        if e.get("unlockType") == "cliff" and len(q) == 1 and q[0] and e.get("category") != "noncirculating":
            saem[int(e["timestamp"]) // DIA] += q[0]
    for s in (j.get("documentedData") or {}).get("data") or []:
        for x in s["data"]:
            ha[int(x["timestamp"]) // DIA] += float(x["unlocked"] or 0)
    dias = sorted(d for d in ha if ha[d] > 0)
    antes = lambda d: next((ha[x] for x in reversed(dias) if x < d), 0)
    return [(d, round(q / antes(d), 4)) for d, q in sorted(saem.items()) if dias and hoje <= d <= hoje + LONGE and d >= dias[0] + NOVA and antes(d) and q / antes(d) >= GRANDE]


def principal():
    hoje, sigla = int(time.time()) // DIA, {x["id"]: x["symbol"].upper() for x in pedir("https://api.coingecko.com/api/v3/coins/list")}
    nomes, lista = pedir(f"{BASE}/emissionsProtocolsList"), {}
    with ThreadPoolExecutor(6) as p:
        for j in p.map(lambda n: pedir(f"{BASE}/emissions/{n}"), nomes):
            moeda = re.sub(r"^(1000000|1000|1M)(?=[A-Z])", "", sigla.get(j.get("gecko_id"), ""))
            for d, parte in datas(j, hoje) if moeda else []:
                k = (d, moeda)
                lista[k] = max(parte, lista.get(k, 0))
    if not lista:
        sys.exit("Não veio data nenhuma: a lista antiga fica como está.")
    f = Path(__file__).resolve().parent.parent / "dados" / "desbloqueios.json"
    f.write_text(json.dumps({"feito": hoje, "datas": [[d, m, x] for (d, m), x in sorted(lista.items())]}, separators=(",", ":")) + "\n", "utf-8")
    print(f"{len(lista)} desbloqueios de {len({m for _, m in lista})} moedas até daqui a {LONGE} dias")


if __name__ == "__main__":
    principal()
