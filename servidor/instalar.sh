#!/usr/bin/env bash
# Instala o servidor do Futures Cockpit num Ubuntu ou Debian:   sudo bash servidor/instalar.sh
# Pode correr-se outra vez para atualizar: as chaves e a senha ficam como estão. Com --senha no fim, cria uma senha nova.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Corre com sudo:  sudo bash servidor/instalar.sh"; exit 1; }
ORIGEM="$(cd "$(dirname "$0")/.." && pwd)"
DESTINO=/opt/futurescockpit
DADOS=/var/lib/futurescockpit
PORTA=8787

echo "1/4  Ficheiros"
command -v python3 >/dev/null || { apt-get update -qq && apt-get install -y -qq python3; }
python3 -c 'import ensurepip, venv' 2>/dev/null || { apt-get update -qq && apt-get install -y -qq python3-venv; }
# Utilizador próprio, sem senha nem acesso: só ele lê as chaves
id cockpit >/dev/null 2>&1 || useradd --system --home-dir "$DADOS" --shell /usr/sbin/nologin cockpit
install -d -m 755 "$DESTINO/servidor" "$DESTINO/dados"
install -m 644 "$ORIGEM"/servidor/{servidor,corretoras,aster,estrategia,bot,pares,retiradas,desbloqueios,notificar}.py "$ORIGEM/servidor/requirements.txt" "$DESTINO/servidor/"
install -m 644 "$ORIGEM"/dados/{mercados,desbloqueios}.json "$DESTINO/dados/"
install -d -m 700 -o cockpit -g cockpit "$DADOS"

echo "2/4  Bibliotecas (demora um minuto)"
[ -x "$DESTINO/venv/bin/python" ] || python3 -m venv "$DESTINO/venv"
"$DESTINO/venv/bin/pip" install --quiet --disable-pip-version-check --require-hashes -r "$DESTINO/servidor/requirements.txt"

echo "3/4  Arranque automático"
cat > /etc/systemd/system/futurescockpit.service <<FIM
[Unit]
Description=Servidor do Futures Cockpit
After=network-online.target
Wants=network-online.target
# Volta sempre a tentar, por mais vezes que caia: pode haver um stop por pôr
StartLimitIntervalSec=0

[Service]
User=cockpit
WorkingDirectory=$DESTINO/servidor
Environment=COCKPIT_DADOS=$DADOS COCKPIT_PORTA=$PORTA PYTHONDONTWRITEBYTECODE=1
ExecStart=$DESTINO/venv/bin/python servidor.py
Restart=always
RestartSec=3
MemoryMax=400M
UMask=0077
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
ReadWritePaths=$DADOS
PrivateTmp=yes
PrivateDevices=yes
ProtectKernelTunables=yes
ProtectControlGroups=yes
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX

[Install]
WantedBy=multi-user.target
FIM
SENHA=""
if [ "${1:-}" = --senha ] || [ ! -f "$DADOS/dados.json" ]; then
  systemctl stop futurescockpit 2>/dev/null || true # a correr, podia gravar a senha antiga por cima da nova
  SENHA="$(cd "$DESTINO/servidor" && runuser -u cockpit -- env PYTHONDONTWRITEBYTECODE=1 "$DESTINO/venv/bin/python" servidor.py --senha --dados "$DADOS")"
fi
systemctl daemon-reload
systemctl enable --quiet futurescockpit
systemctl restart futurescockpit
# O systemd dá por arrancado um programa que cai logo a seguir (a porta ocupada, por exemplo): só está a correr quando responder,
# e a quem chega sem senha ele responde "Senha errada."
responde() {
  python3 - "$PORTA" 2>/dev/null <<'FIM'
import http.client, json, sys
c = http.client.HTTPConnection("127.0.0.1", int(sys.argv[1]), timeout=5)
c.request("GET", "/api/estado")
sys.exit(json.load(c.getresponse())["detail"] != "Senha errada.")
FIM
}
CORRE=""
for _ in {1..10}; do sleep 1; if responde; then CORRE=1; break; fi; done
if [ -z "$CORRE" ]; then
  echo
  echo "Ficou instalado, mas o servidor não arrancou. O que ele escreveu:"
  echo
  journalctl _SYSTEMD_UNIT=futurescockpit.service -n 5 -o cat --no-pager || true
  echo
  [ -z "$SENHA" ] || echo "$SENHA"
  exit 1
fi

echo "4/4  Endereço"
ENDERECO=""
if command -v tailscale >/dev/null && tailscale status >/dev/null 2>&1; then
  # Na primeira vez pode mostrar uma ligação para autorizar o HTTPS na tua conta: abre-a e espera
  tailscale serve --bg "$PORTA"
  ENDERECO="https://$(tailscale status --json | python3 -c 'import json,sys; print(json.load(sys.stdin)["Self"]["DNSName"].rstrip("."))')"
fi
echo
echo "Está a correr."
[ -n "$ENDERECO" ] && echo "Endereço para escrever na app:  $ENDERECO" || echo "Falta o endereço: instala o Tailscale (passo 1 do LEIA-ME.md) e corre este ficheiro outra vez."
[ -z "$SENHA" ] || echo "$SENHA"
