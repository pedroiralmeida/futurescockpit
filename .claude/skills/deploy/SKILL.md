---
name: deploy
description: >-
  Atualiza o servidor do Futures Cockpit (a pasta servidor/, o das ordens e do bot) instalado nesta máquina para o código do main. Corre antes as
  provas dele, confirma que ficou a responder, e sabe voltar ao que lá estava. A app não é aqui: publica-se com o /commit.
  Usar quando o dono pede para atualizar o servidor ou o bot, ou para fazer deploy.
---

# /deploy

Com `--dry-run`, faz os passos 1 e 2 e para. Os passos com **trava** não se saltam.

## 1. É nesta máquina?

```bash
systemctl cat futurescockpit.service > /dev/null 2>&1 && echo "É aqui" || echo "Não é aqui"
```

Se não for, dá ao dono os comandos para ele correr na máquina do servidor, dentro da pasta do projeto, e acaba: `git pull` e `sudo bash servidor/instalar.sh`.

## 2. O que vai mudar

Só se instala o que está publicado: pasta sem nada por gravar e igual ao `origin/main`. Senão, primeiro `/commit` ou `/pull`.

```bash
I=/opt/futurescockpit
for c in $(git log --format=%h -- servidor dados); do for f in $I/servidor/*.py; do git show "$c:servidor/$(basename "$f")" 2>/dev/null | cmp -s - "$f" || continue 2; done; echo "instalado: $c"; break; done
sed -n 's/^VERSAO = "\(.*\)".*/versão: \1/p' $I/servidor/servidor.py servidor/servidor.py
for f in servidor/*.py servidor/requirements.txt dados/mercados.json dados/desbloqueios.json; do cmp -s "$f" "$I/$f" || echo "muda: $f"; done
```

Guarda o commit instalado: é a ele que se volta se correr mal. Se não aparecer nenhum, alguém mexeu nos ficheiros instalados: mostra as diferenças e pergunta. Se nada
muda, está feito. Senão, lê `git log <instalado>..HEAD -- servidor dados` e diz ao dono, em palavras simples, o que o servidor passa a fazer.

## 3. Provas (trava)

`PATH="$PWD/venv/bin:$PATH" testes/correr.sh`, em segundo plano, porque demora uns dez minutos. As linhas `servidor/…` têm de lá estar todas, e certas. Se o `/commit` as
correu agora mesmo sobre este commit, não é preciso repetir.

## 4. Instalar

```bash
sudo bash servidor/instalar.sh
```

- As chaves, a senha e o que o bot tem aberto ficam como estão. Reiniciar a meio de uma ordem é seguro: o que está a meio fica escrito antes de seguir, e ele acaba-o ao
  voltar. Mesmo assim, se já houver uma corretora verdadeira ligada, diz ao dono que vai estar uns segundos em baixo e espera que ele diga que sim.
- `--senha` e `--telemovel`, só se ele pedir. A senha nova fica escrita na conversa, e a antiga deixa de servir em todos os dispositivos.
- O endereço que aparece no fim é da rede privada dele: não se escreve em nenhum ficheiro daqui.
- Se o `sudo` pedir senha, é ele que corre o comando: `! sudo bash servidor/instalar.sh`.

## 5. Confirmar (trava)

```bash
sed -n 's/^VERSAO = "\(.*\)".*/instalada: \1/p' /opt/futurescockpit/servidor/servidor.py
curl -s -m 5 -o /dev/null -w 'resposta: %{http_code}\n' http://127.0.0.1:8787/api/estado    # 401 é o certo: está vivo, e pede a senha
systemctl show futurescockpit -p ActiveState,NRestarts,ActiveEnterTimestamp
sudo journalctl -u futurescockpit --since -3min -o cat --no-pager | tail -20
```

Repete um minuto depois. A hora de arranque tem de ser a mesma e o `NRestarts` 0: um servidor que cai e se levanta de três em três segundos também responde às vezes.

## 6. Se correu mal

Volta ao que lá estava, com o instalador dessa altura, e confirma como no passo 5:

```bash
T=$(mktemp -d); git worktree add --detach "$T/antes" <commit instalado>; sudo bash "$T/antes/servidor/instalar.sh"; git worktree remove --force "$T/antes"
```

Diz ao dono o que falhou, com as linhas do registo, e que ficou na versão antiga.

## 7. No fim

Em poucas linhas: de que versão para que versão, o que há de novo na aba Bot, e o que vem desligado e tem de ser ele a ligar.
