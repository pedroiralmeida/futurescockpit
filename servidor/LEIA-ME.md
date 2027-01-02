# Servidor do Futures Cockpit

É um programa pequeno que corre numa máquina tua. Guarda as chaves das corretoras e envia as ordens que a app pede. Só é
preciso para negociar com dinheiro verdadeiro e para o bot: a conta simulada funciona sem ele.

Existe por duas razões. Uma página web não consegue guardar chaves em segurança, e a Kraken recusa ordens vindas do browser.

O que ele não faz: não levanta nem transfere dinheiro, e recusa ordens acima do limite que definires (começa em 50 $).

## Instalar num VPS (Ubuntu ou Debian)

1. No VPS, copia o projeto e corre o instalador:

   ```
   git clone https://github.com/pedroiralmeida/futurescockpit
   sudo bash futurescockpit/servidor/instalar.sh --telemovel
   ```

   Com `--telemovel` instala também o **Tailscale**, uma rede privada entre os teus aparelhos: o servidor fica acessível ao teu telemóvel e ao teu PC, e a mais ninguém. Aparecem uma ou duas
   ligações para abrires no browser: a primeira é para entrares com a tua conta, a segunda para autorizares o HTTPS. O DNS da máquina fica como está.
2. No fim aparecem o **endereço** e a **senha de acesso**. Escreve-os na app, em Conta, Ligar às corretoras. A senha só aparece uma vez.
3. No telemóvel, instala a app [Tailscale](https://tailscale.com/download) e entra com a mesma conta. Na app onde já ligaste o servidor, em Conta, carrega em "Ligar outro dispositivo", e lê o código
   com a app do telemóvel (Bot, Ler o código). Passa a ter a mesma conta e o mesmo bot, sem escreveres nada.

Ao fim de 180 dias o Tailscale pede para entrar outra vez em cada máquina, e o servidor deixava de se ver. Para não acontecer: em <https://login.tailscale.com/admin/machines>, nos três pontos do
VPS, "Disable key expiry".

Para ver só no PC, sem o Tailscale: corre o instalador sem `--telemovel`, deixa aberta uma janela com `ssh -L 8787:localhost:8787 o-teu-vps` e escreve na app o endereço
`http://localhost:8787`. O bot e o servidor trabalham na mesma com ela fechada. Quando quiseres os outros dispositivos, corre o instalador outra vez com `--telemovel`; a senha fica a mesma.

Da primeira vez, o Chrome pergunta se o site pode aceder a outras apps deste dispositivo (com o `localhost`) ou à tua rede local (com o
Tailscale). Carrega em Permitir: é a ligação ao teu servidor. Se o botão não responder, ou se o bloqueaste sem querer, abre
`chrome://settings/content/siteDetails?site=https%3A%2F%2Fpedroiralmeida.github.io` e, no fim da lista, põe "Apps no dispositivo" ou
"Rede local" em Permitir.

Para atualizar, corre `git pull` e outra vez o instalador. As chaves e a senha ficam. A app diz-te quando precisa de um servidor
mais recente do que o teu (a versão dele aparece em `/api/estado`; esta é a 2.7).

## Experimentar no próprio PC

Só funciona nesse PC e enquanto a janela estiver aberta. Na pasta `servidor`:

```
python -m venv venv
venv/bin/pip install --require-hashes -r requirements.txt
venv/bin/python servidor.py --senha
venv/bin/python servidor.py
```

No Windows, troca `venv/bin/` por `venv\Scripts\`. Na app, o endereço é `http://localhost:8787`.

## Fechar uma posição com uma ordem limite

Desde a versão 1.1, a app pode pedir ao servidor uma ordem limite que só fecha: numa posição long é uma venda acima do preço
atual, num short é uma compra abaixo dele. Vai para a corretora marcada como "só reduz" (reduce-only), ou seja, fecha o que
houver da posição e nunca abre uma ao contrário.

- Escolhes a parte da posição e o preço. Juntas, as ordens de fecho de uma posição não passam do tamanho dela.
- O preço tem de ficar para lá do preço atual. Do lado de cá a ordem executava logo: para isso há o fecho a mercado.
- Cancela-se como qualquer outra ordem, e fechar a posição toda a mercado cancela as que estiverem postas.
- Se a posição acabar de outra maneira (stop, alvo, liquidação, ou fechada no site da corretora), o servidor cancela as ordens
  de fecho que ficaram, uns segundos depois, mesmo com a app fechada. No stop e no alvo não mexe.
- Se a corretora mostrar a ordem sem a marca de "só reduz", o servidor cancela-a logo e escreve isso no registo dele.
- Quando uma ordem de fecho executa, na Kraken e na Bitstamp o stop e o alvo continuam com o tamanho que tinham. Como também
  só reduzem, devem fechar apenas o que restar (está na lista do que falta confirmar, mais abaixo). Na Hyperliquid vão com o
  tamanho a zero, que lá quer dizer "a posição toda": fecham o que houver quando dispararem (desde a versão 2.4).

Para quem quiser ver por dentro: o pedido é `POST /api/posicoes/fechar-limite` com `corretora`, `moeda`, `fracao` (de 0 a 1, a
parte da posição de agora), `preco` e `pedido`. Em `GET /api/conta` estas ordens vêm em `ordens` com `tipo: "fecho"`, o `lado`
da posição que fecham, o `preco`, a `qtd` em moedas e, quando a corretora a dá, a hora em que foram criadas (`criada`).
Cancelam-se em `POST /api/ordens/cancelar`, como as outras.

## Stops parciais

Desde a versão 1.2, um stop também pode fechar só uma parte da posição, e pode haver vários, ao lado do stop da posição toda. Cada um é uma
ordem de stop da corretora, só de reduzir, que executa a mercado quando o preço mark lá chega. Por isso funcionam com a app e o servidor
desligados.

- Juntos, os stops parciais de uma posição não passam do tamanho dela. Contam à parte das ordens de fecho a limite.
- O servidor reconhece-os pelo princípio da identificação que lhes dá ao pô-los. Assim, mudar o stop da posição não os tira.
- Se a posição acabar de outra maneira, o servidor cancela os que ficaram, como faz às ordens de fecho a limite.

Por dentro: `POST /api/posicoes/stop-parcial`, com os mesmos campos do fecho a limite. Em `GET /api/conta` vêm em `ordens`, com
`tipo: "stop"`.

## Quando alguma coisa corre mal

Desde a versão 1.3. Uma resposta que não chega não quer dizer que a ordem não entrou, e é aí que se perde dinheiro: uma posição sem stop, ou a
mesma ordem duas vezes.

- **A corretora não responde a uma ordem.** O servidor vai ver à conta se ela entrou, e só depois diz alguma coisa. Se entrou, põe o stop e o alvo. Uma
  página de erro no lugar da resposta conta como não ter respondido (desde a versão 2.3).
- **O stop não entra.** Fica escrito no ficheiro que ele falta, e o servidor tenta outra vez de poucos em poucos segundos até ficar. A app mostra-o
  no topo. Se entretanto o preço já tiver passado o stop, fecha a posição a mercado.
- **O servidor vai abaixo** entre a ordem e o stop: ao voltar, lê o ficheiro e põe-no. Se foi a meio de mudar um stop, acaba a mudança (desde a versão 2.5).
- **A app não recebe a resposta do servidor.** Volta a perguntar com o mesmo nome de pedido, e o servidor responde o que já fez, em vez de o fazer
  outra vez. Isto vale mesmo que ele tenha recomeçado.
- **Só há quem compre uma parte** quando se manda fechar tudo: insiste até quatro vezes, e diz quanto ficou por fechar. Quando é o servidor a fechar, por
  o preço já ter passado o stop, não larga o que sobrar.
- **Uma corretora não responde.** As outras não esperam por ela: cada uma tem a sua volta (desde a versão 2.4).
- **Trocas a chave de uma corretora** (desligar e ligar outra vez). O stop das ordens limite que lá estão à espera não se perde, desde que a conta seja a mesma. Se uma delas executar
  enquanto a corretora está desligada, a app avisa que a posição pode ter ficado sem ele.
- **Há mais do que uma coisa a acontecer na mesma moeda** (desde a versão 1.4). O stop de uma ordem limite só vale depois de ela executar. Uma posição
  nova não fica com o stop nem com o alvo que outra, já fechada, lá tenha deixado. Um stop que ainda se está a tentar pôr não se perde com um reforço,
  um fecho parcial ou outra ordem. Se a corretora não deixar tirar o stop antigo quando se põe um novo, o servidor insiste até ele sair.
- **Executam várias ordens limite entre duas voltas** (ou com o servidor em baixo). Fica o stop da última que o traga: uma que não o traz não o tira à posição. E um stop que tenhas
  posto no site da corretora fica lá (desde a versão 2.7, também enquanto se insiste num alvo que ela recusa).
- **O stop desaparece da corretora, ou a posição cresce por fora da app** e o stop deixa de chegar para tudo: a app avisa.
- **O preço mudou mais de 1 %** desde que se carregou no botão, ou o preço de uma ordem limite está mais de 1 % para lá do mercado: a ordem não segue.
- **O ficheiro das chaves estraga-se** (falta de luz a meio de uma gravação): usa a cópia anterior, `dados.bak`.

O que continua a depender dele: o stop de uma ordem limite, na Kraken e na Bitstamp, só pode ir para a corretora depois de a ordem executar. Se o
servidor estiver desligado nessa altura, a posição fica sem stop até ele voltar. A app lembra isso antes de se enviar a ordem.

## O bot

Desde a versão 1.5. As regras dele estão no [README](../README.md#o-bot); aqui está o que é preciso saber de o ter a correr.

- Só anda depois de o ligares na aba Bot da app. A conta é a fingir e não precisa de chaves: só lê dados públicos da Binance e da Aster.
- Se a Binance não responder a essa máquina (não responde às de alguns países), usa os volumes e os preços da Aster. O teste de meses passados foi feito
  com os da Binance.
- A lista do dia faz-se às 08:00 UTC e leva uns dois minutos: pede os dados devagar, para não tirar a vez a outros programas teus na mesma máquina. Se a máquina estiver desligada a essa hora, faz-se quando ela voltar. De dias em baixo
  recupera o que aconteceu às vendas postas, pelas velas; as compras desses dias perdem-se.
- Se a Binance não der a lista, insiste, e à terceira avisa. Cortar as que caíram de mais e as que fizeram 60 dias não depende dela: faz-se na mesma.
- O que está a meio fica escrito antes de cada ordem seguir. Se uma resposta se perder, ou a máquina for abaixo, vai ver o que ficou antes de repetir.
- Além dos pumps, vende a descoberto as moedas que a Binance retira e as que vão ter um grande desbloqueio. Desde a versão 2.2 fazem parte dele: andam quando ele está ligado, na mesma conta, e cada
  uma pode desligar-se à parte. Quem vem de uma versão anterior fica com as duas ligadas, e o que elas tinham ganho passa para a conta do bot.
- As moedas que a Binance retira: de dois em dois minutos pergunta-lhe pelos anúncios, na página que toda a gente vê. Se a máquina estiver
  desligada quando sai um, ainda serve durante meia hora. Se uma corretora não responder à hora de vender, tenta outra vez até lá.
- As vendas antes dos grandes desbloqueios: as datas vão-se buscar à DefiLlama uma vez por semana (são uns cem pedidos, nove megabytes), e até lá servem as que vieram com o programa. Se
  não vierem, ficam as de antes e tenta-se daí a seis horas. Se a máquina
  estiver desligada no dia de vender, ainda vende até cinco dias antes do desbloqueio; se estiver no dia de fechar, fecha quando voltar.
- Os ficheiros dele são `bot.json` (as apostas, a lista, os ajustes), `aster-a-fingir.json` (a conta), `retiradas.json` (as moedas que a Binance retira), `calendario.json` (as datas dos desbloqueios) e `desbloqueios.json` (as vendas
  antes dos desbloqueios), ao lado do das chaves. Um `pares.json` que lá esteja é de uma versão antiga, e já não serve para nada. O `endereco` é o do Tailscale, escrito pelo instalador.
- Os avisos no telemóvel vão pelo serviço do browser (o da Google, no Chrome), cifrados: ele entrega-os sem os poder ler.

Por dentro: `GET /api/bot` diz como ele está; `PUT /api/bot` muda os ajustes (`ligado`, `confirmar`, `fresca`, `gasta`, `niveis`, `destravar`); e há
`POST /api/bot/confirmar`, `/vender` e `/recomecar`, `PUT /api/bot/avisos`, e `PUT /api/bot/retiradas` e `/desbloqueios` (`ligado`).

## Chaves das corretoras

Cria uma chave só para esta app, com permissão para negociar e **sem permissão para levantar**.

| Corretora | Onde se cria | O que escolher | Conta de teste |
| --- | --- | --- | --- |
| Kraken | Kraken Futures, Settings, Create Key | General API: Full Access. Withdrawal API: No Access | Não há para particulares |
| Bitstamp | Definições da conta, API | Ver a conta, negociar e derivados. Levantamentos desligados | sandbox.bitstamp.net |
| Hyperliquid | app.hyperliquid.xyz/API | Gera uma API wallet e aprova-a. Usa a chave dela, nunca a da tua carteira | app.hyperliquid-testnet.xyz/API |

A conta de teste da Hyperliquid só dá dinheiro a fingir (1000 USDC, em app.hyperliquid-testnet.xyz/drip) a um endereço que já tenha depositado na verdadeira. Quem entra lá com o email tem outro
endereço na de teste: é preciso exportar a carteira da verdadeira e ligá-la à de teste. A Kraken fechou a dela: agora é só para clientes que peçam para entrar.

A Bitstamp recusa as ligações de alguns servidores alugados, por causa do endereço deles na internet, e a de teste aceita-as. Antes de criares a chave, corre isto na máquina do
servidor: `curl -s -o /dev/null -w '%{http_code}\n' https://www.bitstamp.net/api/v2/server_time/`. Se der 403, dali não dá para usar a conta verdadeira: liga as outras duas, ou põe o
servidor noutra máquina.

## Segurança

- As chaves ficam em `/var/lib/futurescockpit/dados.json`, que só o utilizador do servidor (`cockpit`) pode ler.
- O servidor só escuta na própria máquina. Quem o põe na tua rede, com HTTPS, é o Tailscale.
- O limite por ordem muda-se na app, mas nunca passa do teto (1000 $). O teto só se muda no servidor:

  ```
  sudo systemctl stop futurescockpit
  sudo -u cockpit env COCKPIT_DADOS=/var/lib/futurescockpit /opt/futurescockpit/venv/bin/python /opt/futurescockpit/servidor/servidor.py --teto 2000
  sudo systemctl start futurescockpit
  ```

- Perdeste a senha ou o telemóvel, ou alguém viu a senha? Na pasta do projeto, corre `sudo bash servidor/instalar.sh --senha`: aparece uma
  nova, e a antiga deixa de servir.
- Para parar tudo: `sudo systemctl stop futurescockpit`. Os stops já postos continuam na corretora.

## O que já foi testado, e o que não

- Testado contra corretoras a fingir que respondem no formato da documentação de cada uma: `venv/bin/python testes/teste_servidor.py`. O que
  acontece quando elas falham a meio de uma ordem está em `testes/teste_avarias.py`, e em `testes/teste_acaso.py`, com sessões ao acaso. `testes/teste_limites.py` faz o mesmo só com ordens limite, com mais coisas a cruzarem-se: falham
  entre quatro e oito sessões em cada setecentas, quase todas com o preço a atravessar várias ordens e um stop em dois segundos. `testes/teste_revisao.py` tem o que duas revisões encontraram.
- **Uma fraqueza conhecida.** Com várias ordens limite na mesma moeda, o servidor adivinha qual executou, pelo que a posição cresceu. Quase sempre acerta; quando não acerta, a posição pode ficar
  com o stop de outra ordem. Perguntar à corretora o que cada ordem executou é mais seguro, e está experimentado contra corretoras a fingir, mas falta confirmar as respostas verdadeiras. Até lá, com
  dinheiro verdadeiro, usa uma ordem limite de cada vez em cada moeda, e escreve o stop em todas.
  A app também foi experimentada com este servidor e essas corretoras, do ligar ao fechar de uma posição (`testes/ecra/real.py`).
- O bot tem as provas dele em `testes/teste_bot.py`: as regras, meses inventados com respostas que se perdem e a máquina a ir abaixo a meio, e os avisos
  cifrados. As das moedas retiradas estão em `testes/teste_retiradas.py`, e as dos desbloqueios em `testes/teste_desbloqueios.py`. Foi visto em direto
  a fazer a lista com os dados da Binance, e a comprar e vender a fingir nos livros da Aster, da Hyperliquid e da Kraken. Falta vê-lo a entregar um aviso num telemóvel.
- Mudar o stop na Hyperliquid põe o novo antes de tirar o antigo. A documentação dela não diz se aceita dois stops da posição toda ao mesmo tempo, mas vê-se que sim no histórico público
  de outras contas (a 2 de janeiro de 2027: há dois vivos durante dias). Se um dia deixar de aceitar, a app mostra o erro e o antigo fica.
- As assinaturas da Kraken e da Bitstamp dão o mesmo resultado que a biblioteca ccxt, e a da Hyperliquid foi reconhecida pela rede
  de testes dela.
- O fecho a limite segue a documentação da Kraken (ordem `lmt` com `reduceOnly`) e a biblioteca oficial da Hyperliquid (ordem
  `Gtc` com `reduce_only`). Na Bitstamp junta dois parâmetros que o servidor já usava em separado (ordem limite e `reduce_only`):
  não ficou confirmado na documentação dela que os aceita juntos, por isso experimenta primeiro na conta de teste.
- Os stops parciais só foram testados com as corretoras a fingir. O servidor distingue-os do stop da posição toda pela identificação que lhes
  dá, e a lista de ordens de cada corretora tem um campo para ela (`cliOrdId` na Kraken, `client_order_id` na Bitstamp, `cloid` na
  Hyperliquid). Falta vê-lo numa conta verdadeira: põe um stop de 50 %, muda o da posição toda e confirma que o primeiro continua lá.
- A Hyperliquid cancela sozinha as ordens de fecho quando a posição acaba (também se vê no histórico público). Na Kraken e na Bitstamp não ficou confirmado. O servidor não conta com
  isso: cancela ele as que ficarem sem posição.
- Também não ficou confirmado, na Kraken e na Bitstamp, o que acontece a um stop maior do que a posição que restou depois de
  uma ordem de fecho executar. Por ser uma ordem que só reduz deve fechar só o que resta, mas confirma-o com um valor pequeno.
- O total da conta que a Kraken e a Hyperliquid dizem já traz o que as posições abertas estão a ganhar ou a perder, e a app conta com isso. O da Bitstamp (`account_margin`) deve
  ser igual, mas não ficou confirmado.
- **Ainda não foi usado com uma conta verdadeira.** Começa pelo valor mínimo e confirma no site da corretora que a posição, o stop,
  o alvo e as ordens de fecho ficaram como a app diz.
