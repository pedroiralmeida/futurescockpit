"""Os calendários dos desbloqueios, da DefiLlama, que os dá sem chave: em que dias saem de uma vez muitas moedas novas, e que parte das que já havia.

Há um ficheiro por moeda, e são quinhentos megabytes ao todo. Mas só interessam os das que têm saídas marcadas, que o índice diz quais são, e comprimidos são uns nove. É o servidor que os lê uma
vez por semana (desbloqueios.py), e ferramentas/desbloqueios.py para a lista que vai com a app.
"""
import asyncio
import collections
import re

BASE, SIGLAS, DIA = "https://defillama-datasets.llama.fi", "https://api.coingecko.com/api/v3/coins/list", 86400
GRANDE, NOVA, LONGE = 0.10, 30, 550  # a parte das que já há a partir da qual conta; os dias depois de a moeda nascer em que ainda não conta; e até quantos dias à frente se vai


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


def quais(indice, nomes, hoje):
    """Os ficheiros que é preciso ler: os das moedas com alguma saída de uma vez daqui para a frente, e os poucos que o índice não traz"""
    nome = lambda x: x.get("protocolSlug") or x["name"].lower().replace(" ", "-")
    tem = {nome(x): any(e.get("unlockType") == "cliff" and hoje <= int(e["timestamp"]) // DIA <= hoje + LONGE for e in x.get("events") or []) for x in indice}
    return [n for n in nomes if tem.get(n, True)]


async def ler(pedir, hoje):
    """[(dia, moeda, parte)], por ordem. pedir(url): o que lá está, já lido."""
    siglas, indice, nomes = await asyncio.gather(pedir(SIGLAS), pedir(f"{BASE}/emissionsIndex"), pedir(f"{BASE}/emissionsProtocolsList"))
    siglas, vagas, lista = {x["id"]: x["symbol"].upper() for x in siglas}, asyncio.Semaphore(4), {}

    async def um(nome):
        async with vagas:
            j = await pedir(f"{BASE}/emissions/{nome}")
        moeda = re.sub(r"^(1000000|1000|1M)(?=[A-Z])", "", siglas.get(j.get("gecko_id"), ""))
        for d, parte in datas(j, hoje) if moeda else []:
            lista[d, moeda] = max(parte, lista.get((d, moeda), 0))
    await asyncio.gather(*map(um, quais(indice["data"], nomes, hoje)))
    return [(d, m, x) for (d, m), x in sorted(lista.items())]
