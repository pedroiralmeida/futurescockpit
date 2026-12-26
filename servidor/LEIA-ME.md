# Servidor do FuturesCockpit

É um programa pequeno que corre numa máquina tua. Guarda as chaves das corretoras e envia as ordens que a app pede. Só é
preciso para negociar com dinheiro verdadeiro: a conta simulada funciona sem ele.

Existe por duas razões. Uma página web não consegue guardar chaves em segurança, e a Kraken recusa ordens vindas do browser.

O que ele não faz: não levanta nem transfere dinheiro, e recusa ordens acima do limite que definires (começa em 50 $).

## Instalar num VPS (Ubuntu ou Debian)

1. **Tailscale.** É uma rede privada entre os teus aparelhos: o servidor fica acessível ao teu telemóvel e ao teu PC, e a mais
   ninguém. Instala-o no VPS, no telemóvel e no PC a partir de <https://tailscale.com/download> e entra com a mesma conta nos três.
2. No VPS, copia o projeto e corre o instalador:

   ```
   git clone https://github.com/pedroiralmeida/futurescockpit
   sudo bash futurescockpit/servidor/instalar.sh
   ```

3. No fim aparecem o **endereço** e a **senha de acesso**. Escreve-os na app, em Conta, Ligar às corretoras. A senha só aparece uma vez.

O browser pode perguntar se o site pode aceder à rede local: responde que sim, é a ligação ao teu servidor.

Para atualizar, corre `git pull` e outra vez o instalador. As chaves e a senha ficam.

## Experimentar no próprio PC

Só funciona nesse PC e enquanto a janela estiver aberta. Na pasta `servidor`:

```
python -m venv venv
venv/bin/pip install --require-hashes -r requirements.txt
venv/bin/python servidor.py --senha
venv/bin/python servidor.py
```

No Windows, troca `venv/bin/` por `venv\Scripts\`. Na app, o endereço é `http://localhost:8787`.

## Chaves das corretoras

Cria uma chave só para esta app, com permissão para negociar e **sem permissão para levantar**.

| Corretora | Onde se cria | O que escolher | Conta de teste |
| --- | --- | --- | --- |
| Kraken | Kraken Futures, Settings, Create Key | General API: Full Access. Withdrawal API: No Access | Não há para particulares |
| Bitstamp | Definições da conta, API | Ver a conta, negociar e derivados. Levantamentos desligados | sandbox.bitstamp.net |
| Hyperliquid | app.hyperliquid.xyz/API | Gera uma API wallet e aprova-a. Usa a chave dela, nunca a da tua carteira | app.hyperliquid-testnet.xyz/API |

## Segurança

- As chaves ficam em `/var/lib/futurescockpit/dados.json`, que só o utilizador do servidor (`cockpit`) pode ler.
- O servidor só escuta na própria máquina. Quem o põe na tua rede, com HTTPS, é o Tailscale.
- O limite por ordem muda-se na app, mas nunca passa do teto (1000 $). O teto só se muda no servidor:

  ```
  sudo -u cockpit env COCKPIT_DADOS=/var/lib/futurescockpit /opt/futurescockpit/venv/bin/python /opt/futurescockpit/servidor/servidor.py --teto 2000
  sudo systemctl restart futurescockpit
  ```

- Perdeste a senha ou o telemóvel? Troca `--teto 2000` por `--senha` nos comandos de cima: a senha antiga deixa de servir.
- Para parar tudo: `sudo systemctl stop futurescockpit`. Os stops já postos continuam na corretora.

## O que já foi testado, e o que não

- Testado contra corretoras a fingir que respondem no formato da documentação de cada uma: `venv/bin/python testes/teste_servidor.py`.
- As assinaturas da Kraken e da Bitstamp dão o mesmo resultado que a biblioteca ccxt, e a da Hyperliquid foi reconhecida pela rede
  de testes dela.
- **Ainda não foi usado com uma conta verdadeira.** Começa pelo valor mínimo e confirma no site da corretora que a posição, o stop
  e o alvo ficaram como a app diz.
