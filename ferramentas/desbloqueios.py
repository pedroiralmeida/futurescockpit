#!/usr/bin/env python3
"""Refaz dados/desbloqueios.json: as datas marcadas em que saem de uma vez muitas moedas novas (servidor/desbloqueios.py usa-as).

  python3 ferramentas/desbloqueios.py

Os calendários são os da DefiLlama (ver servidor/calendario.py). O servidor também os vai ver, uma vez por semana: esta lista é a de quem acabou de o instalar, e a que fica se eles não vierem."""
import asyncio
import gzip
import json
import sys
import time
import urllib.request
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RAIZ / "servidor"))
from calendario import DIA, LONGE, ler


def pedir(url):
    for k in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0", "Accept-Encoding": "gzip"}), timeout=60) as r:
                t = r.read()
                return json.loads(gzip.decompress(t) if r.headers.get("Content-Encoding") == "gzip" else t)
        except (OSError, ValueError) as e:
            erro = e
            time.sleep(2 * (k + 1))
    raise SystemExit(f"{url}: {erro}")


if __name__ == "__main__":
    hoje = int(time.time()) // DIA
    lista = asyncio.run(ler(lambda url: asyncio.to_thread(pedir, url), hoje))
    if not lista:
        sys.exit("Não veio data nenhuma: a lista antiga fica como está.")
    (RAIZ / "dados" / "desbloqueios.json").write_text(json.dumps({"feito": hoje, "datas": lista}, separators=(",", ":")) + "\n", "utf-8")
    print(f"{len(lista)} desbloqueios de {len({m for _, m, _ in lista})} moedas até daqui a {LONGE} dias")
