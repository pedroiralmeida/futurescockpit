#!/usr/bin/env bash
# Instala o servidor do Futures Cockpit num Ubuntu ou Debian:   sudo bash servidor/instalar.sh
# Pode correr-se outra vez para atualizar: as chaves e a senha ficam como estão. No fim pode levar:
#   --senha       cria uma senha nova
#   --telemovel   instala também o Tailscale, uma rede privada entre os teus aparelhos, para o telemóvel chegar aqui
set -euo pipefail
SENHA_NOVA="" TELEMOVEL=""
for x in "$@"; do
  case "$x" in
    --senha) SENHA_NOVA=1 ;;
    --telemovel) TELEMOVEL=1 ;;
    *) echo "Não conheço $x. Há --senha e --telemovel."; exit 1 ;;
  esac
done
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
install -m 644 "$ORIGEM"/servidor/{servidor,corretoras,aster,estrategia,bot,precos,retiradas,calendario,desbloqueios,notificar}.py "$ORIGEM/servidor/requirements.txt" "$DESTINO/servidor/"
rm -f "$DESTINO/servidor/pares.py" # saiu na versão 2.2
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
if [ -n "$SENHA_NOVA" ] || [ ! -f "$DADOS/dados.json" ]; then
  systemctl stop futurescockpit 2>/dev/null || true # a correr, podia gravar a senha antiga por cima da nova
  SENHA="$(cd "$DESTINO/servidor" && runuser -u cockpit -- env PYTHONDONTWRITEBYTECODE=1 "$DESTINO/venv/bin/python" servidor.py --senha --dados "$DADOS")"
  trap 'echo "$SENHA"' EXIT # aparece no fim, mesmo que isto pare a meio: não se volta a ver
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
  exit 1
fi

echo "4/4  Endereço"
if [ -n "$TELEMOVEL" ]; then
  command -v tailscale >/dev/null || { command -v curl >/dev/null || apt-get install -y -qq curl; curl -fsSL https://tailscale.com/install.sh | sh; }
  if ! tailscale status >/dev/null 2>&1; then
    echo
    echo "Abre a ligação que vai aparecer e entra com a tua conta (a mesma que vais usar no telemóvel). Isto continua sozinho."
    tailscale up --accept-dns=false # sem mexer no DNS desta máquina, que pode ter outros programas
  fi
fi
ENDERECO=""
# Na primeira vez, o 'serve' pode mostrar uma ligação para autorizar o HTTPS na tua conta: abre-a e espera
if command -v tailscale >/dev/null && tailscale status >/dev/null 2>&1 && tailscale serve --bg "$PORTA"; then
  ENDERECO="https://$(tailscale status --json | python3 -c 'import json,sys; print(json.load(sys.stdin)["Self"]["DNSName"].rstrip("."))')"
fi
echo
echo "Está a correr."
if [ -n "$ENDERECO" ]; then
  # O servidor lê-o daqui, para a app do PC o passar aos outros dispositivos
  install -m 640 -g cockpit /dev/stdin "$DADOS/endereco" <<< "$ENDERECO"
  # Chega-se lá por HTTPS? A primeira vez demora: é quando se pede o certificado
  python3 - "${ENDERECO#https://}" "$(tailscale ip -4 | head -1)" 2>/dev/null <<'FIM' || echo "Ainda não responde neste endereço. Costuma ser o certificado a chegar: espera uns minutos antes de tentares."
import socket, ssl, sys
nome, ip = sys.argv[1:]
s = ssl.create_default_context().wrap_socket(socket.create_connection((ip, 443), timeout=90), server_hostname=nome)
s.sendall(f"GET /api/estado HTTP/1.1\r\nHost: {nome}\r\nConnection: close\r\n\r\n".encode())
veio = b""
while x := s.recv(4096):
    veio += x
sys.exit(b"Senha errada." not in veio)
FIM
  echo "Endereço:  $ENDERECO"
  echo "No telemóvel, instala a app Tailscale e entra com a mesma conta. Depois, na app do PC, em Conta, carrega em \"Ligar outro dispositivo\" e lê o código com o telemóvel."
else
  rm -f "$DADOS/endereco"
  echo "Por agora só se chega aqui com a janela do ssh aberta. Para veres o bot também no telemóvel:  sudo bash servidor/instalar.sh --telemovel"
fi
