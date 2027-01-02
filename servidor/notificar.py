"""Avisos no telemóvel e no PC, mesmo com a app fechada (Web Push).

Cada browser que os aceita dá um endereço seu, num serviço da Google, da Mozilla, da Apple ou da Microsoft. O aviso segue cifrado para ele (RFC 8291): esses
serviços entregam-no sem o conseguirem ler. O servidor identifica-se com uma chave só dele, criada na primeira vez (VAPID, RFC 8292).
"""
import base64
import hashlib
import hmac
import json
import logging
import os
import re
import time
from urllib.parse import urlsplit

from Crypto.Cipher import AES
from Crypto.Hash import SHA256
from Crypto.PublicKey import ECC
from Crypto.Signature import DSS

from corretoras import REDE, Erro

log = logging.getLogger("cockpit")
# Só se escreve a estes: o endereço vem de fora, e sem isto o servidor ligava-se a qualquer sítio que lhe pedissem
SERVICOS = re.compile(r"(^|\.)(fcm\.googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)$")
QUEM = "https://pedroiralmeida.github.io/futurescockpit/"


def b64(x):
    return base64.urlsafe_b64encode(x).rstrip(b"=").decode()


def de_b64(x):
    return base64.urlsafe_b64decode(x + "=" * (-len(x) % 4))


def publica(chave):
    """Os 65 bytes da chave pública, como o browser os quer"""
    q = chave.pointQ
    return b"\x04" + int(q.x).to_bytes(32, "big") + int(q.y).to_bytes(32, "big")


def ponto(b):
    if len(b) != 65 or b[0] != 4:
        raise ValueError("não é uma chave P-256")
    return ECC.construct(curve="P-256", point_x=int.from_bytes(b[1:33], "big"), point_y=int.from_bytes(b[33:], "big"))


def cifrar(texto, dele, segredo, minha=None, sal=None):
    """O corpo do pedido (aes128gcm). dele e segredo: as duas chaves que o browser deu."""
    minha, sal = minha or ECC.generate(curve="P-256"), sal or os.urandom(16)
    juntar = lambda chave, dados: hmac.new(chave, dados, hashlib.sha256).digest()
    comum = int((ponto(dele).pointQ * minha.d).x).to_bytes(32, "big")
    base = juntar(juntar(segredo, comum), b"WebPush: info\x00" + dele + publica(minha) + b"\x01")
    prk = juntar(sal, base)
    cifra = AES.new(juntar(prk, b"Content-Encoding: aes128gcm\x00\x01")[:16], AES.MODE_GCM, nonce=juntar(prk, b"Content-Encoding: nonce\x00\x01")[:12])
    corpo, selo = cifra.encrypt_and_digest(texto + b"\x02")
    return sal + (4096).to_bytes(4, "big") + bytes([65]) + publica(minha) + corpo + selo


def bilhete(chave, endereco, agora=None):
    """Quem manda, assinado (VAPID). Vale 12 horas."""
    u = urlsplit(endereco)
    partes = [b64(json.dumps(x, separators=(",", ":")).encode()) for x in ({"typ": "JWT", "alg": "ES256"}, {"aud": f"{u.scheme}://{u.netloc}", "exp": int(agora or time.time()) + 43200, "sub": QUEM})]
    assinatura = DSS.new(chave, "fips-186-3").sign(SHA256.new(".".join(partes).encode()))
    return f"vapid t={'.'.join(partes)}.{b64(assinatura)}, k={b64(publica(chave))}"


class Avisos:
    """caderno: onde ficam a chave (vapid) e quem quer receber os avisos (inscritos)."""

    def __init__(self, http, caderno):
        self.http, self.k = http, caderno
        if not caderno.d["vapid"]:
            caderno.d["vapid"] = ECC.generate(curve="P-256").export_key(format="PEM")
            caderno.gravar()
        self.chave = ECC.import_key(caderno.d["vapid"])

    @property
    def publica(self):
        return b64(publica(self.chave))

    def inscrever(self, x):
        try:
            u, chaves = urlsplit(x["endpoint"]), {k: str(x["keys"][k]) for k in ("p256dh", "auth")}
            ponto(de_b64(chaves["p256dh"]))
            certo = u.scheme == "https" and SERVICOS.search(u.hostname or "") and len(x["endpoint"]) < 1000 and len(de_b64(chaves["auth"])) == 16
        except (AttributeError, KeyError, TypeError, ValueError):
            certo = False
        if not certo:
            raise Erro("Este browser não deu um endereço de avisos que eu conheça.")
        self.k.d["inscritos"] = [*[y for y in self.k.d["inscritos"] if y["endpoint"] != x["endpoint"]][-9:], {"endpoint": x["endpoint"], "keys": chaves}]
        self.k.gravar()

    def sair(self, endereco):
        antes = len(self.k.d["inscritos"])
        self.k.d["inscritos"] = [y for y in self.k.d["inscritos"] if y["endpoint"] != endereco]
        if len(self.k.d["inscritos"]) != antes:
            self.k.gravar()

    async def mandar(self, texto):
        for x in list(self.k.d["inscritos"]):
            try:
                corpo = cifrar(json.dumps({"texto": texto}, ensure_ascii=False).encode()[:3000], de_b64(x["keys"]["p256dh"]), de_b64(x["keys"]["auth"]))
                cab = {"Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", "TTL": "86400", "Urgency": "high", "Authorization": bilhete(self.chave, x["endpoint"])}
                async with self.http.post(x["endpoint"], data=corpo, headers=cab) as r:
                    if r.status in (404, 410):  # esse browser já não os quer, ou a app foi desinstalada
                        self.sair(x["endpoint"])
                    elif r.status >= 300:
                        log.warning("o aviso não seguiu: %s %s", r.status, (await r.text())[:200])
            except REDE as e:
                log.warning("o aviso não seguiu: %r", e)
