// Conta: simulada ou real, ligação às contas verdadeiras, sincronização e versão. Os saldos têm uma aba só deles (ecra-saldos.js).
import { el, dolar, lerNumero, DINHEIRO, paraCampo, aviso, hora, adiar } from './util.js';
import { nomeCorretora, mercadosDe } from './corretoras.js';
import { estado, local, mudou, gravarLocal, recomecarSimulacao, mudouLigacao } from './loja.js';
import * as contas from './contas.js';
import * as srv from './servidor.js';
import * as sync from './sincronizar.js';
import { instalada, instalar, mudouInstalar, porInstalar, porSeparar, separar } from './instalar.js';
import { procurar, vista } from './atualizar.js';

// O que cada corretora pede para se ligar. As chaves vão diretas para o teu servidor.
const CHAVES = {
  kraken: { campos: [['chave', 'Public key'], ['segredo', 'Private key']],
    como: 'Na Kraken Futures: Settings, Create Key. Em General API escolhe Full Access e em Withdrawal API escolhe No Access.' },
  bitstamp: { teste: 'sandbox.bitstamp.net', campos: [['chave', 'API key'], ['segredo', 'Secret']],
    como: 'Na Bitstamp, nas definições da conta, em API. A chave precisa de ver a conta, negociar e usar derivados. Deixa os levantamentos desligados.' },
  hyperliquid: { teste: 'app.hyperliquid-testnet.xyz', campos: [['endereco', 'Endereço da tua carteira (0x…)'], ['segredo', 'Chave da API wallet']],
    como: 'Em app.hyperliquid.xyz/API gera uma API wallet e aprova-a. Essa chave só negoceia: não consegue levantar dinheiro. Nunca ponhas aqui a chave da tua carteira.' },
};

export function ecraConta(raiz, { caixa, mudouModo, versao, fecharPainel, tradingView, verSaldos }) {
  const corpo = el('div');
  raiz.append(el('div.c-cab.so-largo', {}, el('h2', {}, 'Conta e ligações'), el('button.simples', { onclick: fecharPainel }, 'Fechar')), corpo);

  // ---------- Instalar ----------
  const blocoInstalar = () => porInstalar() && el('section.c-bloco', {}, el('div.c-cab', {}, el('h3', {}, 'Instalar a app'), el('button.simples', { onclick: () => instalar(caixa) }, 'Instalar')),
    el('p.s', {}, instalada() ? 'Fica com um ícone só dela, que podes afixar na barra de tarefas. A conta é a mesma.' : 'Fica com ícone próprio e abre em ecrã inteiro, sem a barra do browser.'));
  const blocoBotoes = () => porSeparar() && el('section.c-bloco', {}, el('div.c-cab', {}, el('h3', {}, 'Janela só da app'), el('button.simples', { onclick: () => separar(caixa) }, 'Separar')),
    el('p.s', {}, 'Instalada à parte, para as extensões do teu browser não poderem ler o que aqui está.'));

  // ---------- Corretoras em uso ----------
  const blocoCorretoras = () => el('section.c-bloco', {}, el('div.c-cab', {}, el('h3', {}, 'Corretoras em uso'), el('button.simples', { onclick: () => verSaldos({ mudar: true }) }, 'Mudar')),
    el('p.s', {}, `${contas.ativas().map(nomeCorretora).join(', ') || 'Nenhuma'}. Os saldos e as transferências estão na aba Saldos.`));

  // ---------- Conta simulada ou real ----------
  function blocoModo() {
    const seg = el('div.seg', { role: 'radiogroup', 'aria-label': 'Conta' });
    const pode = srv.configurado() && srv.ligadas().length;
    const por = (m) => async () => {
      if (local.modo === m) return;
      if (m === 'real' && !pode) return aviso('Para usar a conta real, liga primeiro uma corretora, mais abaixo.');
      if (m === 'real' && !(await caixa.perguntar('Passar para a conta real', `As ordens passam a ir para ${srv.ligadas().map(nomeCorretora).join(' e ')}, com dinheiro verdadeiro nas contas que não forem de teste.`, 'Passar para a real'))) return;
      local.modo = m; gravarLocal(); mudouModo(); desenhar();
    };
    for (const [m, t] of [['simulado', 'Simulada'], ['real', 'Real']]) seg.append(el('button', { role: 'radio', 'aria-checked': String(local.modo === m), onclick: por(m) }, t));
    return el('section.c-bloco', {}, el('h3', {}, 'Conta'), seg,
      local.modo === 'real' ? el('p.s', {}, 'As ordens são enviadas pelo teu servidor para as corretoras ligadas.')
        : el('p.s', {}, 'Dinheiro a fingir, com preços e livros de ordens verdadeiros. Conta as comissões, a derrapagem e o funding, que é a taxa que longs e shorts pagam uns aos outros de tempos a tempos. Os stops só são vigiados com a app aberta: ao voltares, ela vê nas velas o que teria acontecido.'));
  }

  // ---------- Servidor e chaves ----------
  function ligarServidor() {
    const u = el('input', { type: 'url', autocomplete: 'off', spellcheck: 'false', placeholder: 'https://', value: local.servidor.url, 'aria-label': 'Endereço do servidor' });
    const c = el('input', { type: 'password', autocomplete: 'off', 'aria-label': 'Senha de acesso ao servidor' });
    const erro = el('p.o-erro');
    caixa.abrir('Ligar ao teu servidor', [
      el('p.s', {}, 'A instalação mostra, no fim, o endereço e a senha de acesso.'),
      el('label.campo', {}, el('span.rotulo', {}, 'Endereço'), el('div.entrada', {}, u)), el('label.campo', {}, el('span.rotulo', {}, 'Senha de acesso'), el('div.entrada', {}, c)), erro,
    ], [['Cancelar'], ['Ligar', async () => {
      try { await srv.ligar(u.value, c.value, (t) => { erro.textContent = t; }); } catch (e) { erro.textContent = e.message; return false; }
      aviso('Servidor ligado. O bot está na aba Bot; para as ordens verdadeiras, liga uma corretora.', 'bom'); srv.lerContas(); return true;
    }]]);
  }
  function ligarCorretora(id) {
    const d = CHAVES[id], v = { ambiente: d.teste ? 'teste' : 'real' }, erro = el('p.o-erro');
    const campos = d.campos.map(([k, nome]) => { const i = el('input', { type: k === 'endereco' ? 'text' : 'password', autocomplete: 'off', spellcheck: 'false', oninput: () => { v[k] = i.value.trim(); } }); return el('label.campo', {}, el('span.rotulo', {}, nome), el('div.entrada', {}, i)); });
    const seg = d.teste && el('div.seg', { role: 'radiogroup', 'aria-label': 'Tipo de conta' });
    const marcar = () => { for (const b of seg.children) b.setAttribute('aria-checked', String(b.dataset.a === v.ambiente)); };
    if (seg) { for (const [a, t] of [['teste', 'Conta de teste'], ['real', 'Conta real']]) seg.append(el('button', { type: 'button', role: 'radio', dataset: { a }, onclick: () => { v.ambiente = a; marcar(); } }, t)); marcar(); }
    caixa.abrir(`Ligar à ${nomeCorretora(id)}`, [
      seg && el('div.campo', {}, seg, el('small.s', {}, `A conta de teste tem chaves próprias, criadas em ${d.teste}. O dinheiro é a fingir.`)),
      !d.teste && el('p.nota', {}, `A ${nomeCorretora(id)} não tem contas de teste para particulares: esta ligação usa dinheiro verdadeiro.`),
      el('p.s', {}, d.como), ...campos, el('p.s', {}, 'A chave vai direta deste ecrã para o teu servidor e só fica guardada lá.'), erro,
    ].filter(Boolean), [['Cancelar'], ['Ligar', async () => {
      if (d.campos.some(([k]) => !v[k])) { erro.textContent = 'Preenche todos os campos.'; return false; }
      try { await srv.ligarCorretora(id, v); } catch (e) { erro.textContent = e.message; return false; }
      aviso(`${nomeCorretora(id)} ligada.`, 'bom'); return true;
    }]]);
  }
  function blocoServidor() {
    if (!srv.configurado()) {
      return el('section.c-bloco', {}, el('h3', {}, 'Ligar às corretoras'),
        el('p.s', {}, 'As ordens verdadeiras passam por um pequeno servidor teu, que guarda as chaves. Uma página web não as pode guardar em segurança, e a Kraken nem aceita ordens vindas do browser. É também nele que corre o bot, que não precisa de corretora nenhuma.'),
        el('ol.passos', {}, el('li', {}, 'Instala o servidor num VPS ou no teu PC. As instruções estão na pasta ', el('a.ligacao', { href: 'https://github.com/pedroiralmeida/futurescockpit/blob/main/servidor/LEIA-ME.md', target: '_blank', rel: 'noopener' }, 'servidor'), '.'), el('li', {}, 'Escreve aqui o endereço e a senha que ele te der.'), el('li', {}, 'Liga cada corretora com uma chave que só possa negociar, sem levantamentos.')),
        el('div', {}, el('button.simples', { onclick: ligarServidor }, 'Já instalei, ligar')));
    }
    const s = srv.servidor, lim = s.info?.limites;
    const linhas = Object.keys(CHAVES).map((id) => {
      const c = s.info?.corretoras?.[id], erro = s.contas.erros?.[id];
      return el('div.c-linha', {}, el('span', {}, el('b', {}, nomeCorretora(id)), el('br'), el(`small${erro ? '.alerta' : ''}`, {}, erro || (c?.ligada ? (c.ambiente === 'teste' ? 'Ligada, conta de teste' : 'Ligada, conta real') : 'Por ligar'))),
        c?.ligada ? el('button.mini', { onclick: async () => { if (await caixa.perguntar(`Desligar a ${nomeCorretora(id)}`, 'A chave é apagada do servidor. As posições abertas ficam como estão na corretora, com os stops que lá estiverem.', 'Desligar', 'perigo')) { try { await srv.desligarCorretora(id); } catch (e) { aviso(e.message, 'erro'); } } } }, 'Desligar')
          : el('button.mini', { onclick: () => ligarCorretora(id), disabled: !s.info }, 'Ligar'));
    });
    const teto = lim && el('input', { type: 'text', inputmode: 'decimal', 'aria-label': 'Valor máximo de cada ordem', value: paraCampo(lim.ordem, 2), onchange: async () => { const x = lerNumero(teto.value, DINHEIRO); if (!(x > 0)) return; try { await srv.mudarLimites({ ordem: x }); aviso(`O servidor recusa ordens acima de ${dolar(x)}.`); } catch (e) { aviso(e.message, 'erro'); } } });
    return el('section.c-bloco', {}, el('div.c-cab', {}, el('h3', {}, 'Ligar às corretoras'), el('button.mini', { onclick: async () => { if (await caixa.perguntar('Desligar do servidor', 'Este dispositivo deixa de falar com o servidor. As chaves continuam guardadas lá.', 'Desligar', 'perigo')) { srv.desligar(); mudouModo(); } } }, 'Desligar do servidor')),
      el(`p.${s.erro ? 'alerta' : 's'}`, {}, s.erro || `Ligado a ${local.servidor.url.replace(/^https?:\/\//, '')}.`), ...linhas,
      teto && el('div.c-linha', {}, el('span', {}, 'Valor máximo por ordem', el('br'), el('small', {}, 'o servidor recusa tudo o que passe disto')), el('div.entrada', {}, teto, el('span.fim', {}, '$'))));
  }

  // ---------- A mesma conta em todo o lado ----------
  const ligarA = async (l, de) => { await sync.ligarSync(l.repo, l.token, de); aviso('Este dispositivo já tem a mesma conta dos outros.', 'bom'); };
  function comToken() {
    const r = el('input', { type: 'text', autocomplete: 'off', spellcheck: 'false', placeholder: 'utilizador/repositório', value: local.sync.repo, 'aria-label': 'Repositório' });
    const t = el('input', { type: 'password', autocomplete: 'off', 'aria-label': 'Token do GitHub' }), erro = el('p.o-erro');
    caixa.abrir('Ligar com um token do GitHub', [el('p.s', {}, 'Só é preciso no primeiro dispositivo. Precisas de um repositório privado e de um token com permissão de escrita (Contents: Read and write) só nesse repositório.'),
      el('label.campo', {}, el('span.rotulo', {}, 'Repositório privado'), el('div.entrada', {}, r)), el('label.campo', {}, el('span.rotulo', {}, 'Token'), el('div.entrada', {}, t)), erro],
    [['Cancelar'], ['Ligar', async () => { try { await ligarA({ repo: r.value, token: t.value }, 'token'); } catch (e) { erro.textContent = e.message; return false; } return true; }]]);
  }
  // Neste dispositivo, ainda por ligar
  function ligarEste() {
    const i = el('input', { type: 'text', autocomplete: 'off', spellcheck: 'false', placeholder: 'cola aqui a ligação', 'aria-label': 'Ligação copiada do outro dispositivo' }), erro = el('p.o-erro');
    // O código lido com a câmara pode abrir noutra janela do mesmo browser: liga-se lá, e aqui a janela fecha-se sozinha
    const largar = mudouLigacao.ouvir((qual) => { if (qual === 'sync' && sync.ligado()) { caixa.fechar(); aviso('Este dispositivo já tem a mesma conta dos outros.', 'bom'); } });
    caixa.abrir('Ter aqui a mesma conta', [
      el('ol.passos', {}, el('li', {}, 'Abre a app onde a conta já está sincronizada.'), el('li', {}, 'Lá, em Conta, carrega em “Ligar outro dispositivo”.'), el('li', {}, 'Lê o código com a câmara deste telemóvel, ou copia a ligação e cola-a aqui.')),
      el('div.campo', {}, el('div.entrada', {}, i)), erro, el('p.s', {}, 'Ainda não ligaste nenhum? ', el('button.a-ligar', { type: 'button', onclick: comToken }, 'Liga com um token do GitHub')),
    ], [['Cancelar'], ['Ligar', async () => {
      const l = sync.lerLigacao(i.value);
      if (!l) { erro.textContent = 'Isso não é uma ligação completa. Copia-a com o botão “Copiar ligação” do outro dispositivo.'; return false; }
      try { await ligarA(l, 'ligacao'); } catch (e) { erro.textContent = e.message; return false; }
      return true;
    }]]).addEventListener('close', largar, { once: true });
  }
  // Num dispositivo já ligado, para ligar outro
  function ligarOutro() {
    const l = sync.ligacaoParaOutro(), q = el('div.qr'), i = el('input', { type: 'text', readonly: true, value: l, 'aria-label': 'Ligação', onfocus: () => i.select() }), aMao = el('div.campo', { hidden: true }, el('div.entrada', {}, i));
    import('./qr.js').then((m) => { q.innerHTML = m.qrSvg(l); }).catch(() => { q.remove(); aMao.hidden = false; });
    caixa.abrir('Ligar outro dispositivo', [
      el('p.s', {}, 'Num telemóvel, aponta a câmara ao código e abre a ligação. Noutro browser, copia a ligação e cola-a na barra do endereço.'), q, aMao,
      el('p.s', {}, `Esta ligação dá acesso ao teu repositório privado ${local.sync.repo}: não a mandes a ninguém.`),
    ], [['Fechar'], ['Copiar ligação', async () => {
      try { await navigator.clipboard.writeText(l); aviso('Ligação copiada. Cola-a na barra do endereço do outro browser.', 'bom'); } catch { aMao.hidden = false; i.focus(); aviso('Copia tu a ligação que está na janela.'); }
      return false;
    }]]);
  }
  // Abriu-se aqui uma ligação de outro dispositivo. Pergunta-se sempre: quem a abrisse por engano passava a guardar a conta no
  // repositório de outra pessoa.
  async function ligarCom(l) {
    if (sync.ligado() && local.sync.repo === l.repo && local.sync.token === l.token) return aviso('Este dispositivo já estava ligado a essa conta.', 'bom');
    if (!await caixa.perguntar('Ter aqui a mesma conta', `As posições, as ordens, os saldos, as favoritas, as preferências e os desenhos passam a ser os mesmos neste dispositivo e nos outros. Ficam guardados no repositório privado ${l.repo}. O que já tens aqui junta-se ao que lá está.`, 'Ligar')) return;
    try { await ligarA(l, 'ligacao'); } catch (e) { aviso(e.message, 'erro'); }
  }
  function blocoSync() {
    const s = local.sync, forja = !sync.ligado() && sync.ligacaoDaForja();
    return el('section.c-bloco', {}, el('h3', {}, 'A mesma conta em todo o lado'),
      ...(sync.ligado() ? [
        el('p.s', {}, 'As posições, as ordens, os saldos, as favoritas, as preferências e os desenhos são os mesmos em todos os dispositivos ligados. Ficam num repositório privado teu; as ligações às corretoras não vão para lá.'),
        el('div.c-linha', {}, el('span', {}, s.repo, el('br'), el(`small${s.erro ? '.alerta' : ''}`, {}, s.erro || (s.ultima ? `Sincronizado às ${hora(s.ultima)}${s.de === 'forja' ? ', com a ligação da Forja' : ''}` : 'A sincronizar…'))), el('button.mini', { onclick: () => sync.desligarSync() }, 'Desligar')),
        el('div.fichas', {}, el('button.simples', { onclick: ligarOutro }, 'Ligar outro dispositivo')),
      ] : [
        el('p.s', {}, 'Esta conta só existe neste browser. Liga-o para veres aqui as mesmas posições, ordens, favoritas e desenhos dos teus outros dispositivos.'),
        el('div.fichas', {}, forja && el('button.simples', { onclick: async () => { try { await ligarA(forja, 'forja'); } catch (e) { aviso(e.message, 'erro'); } } }, 'Usar a ligação da Forja'), el('button.simples', { onclick: ligarEste }, 'Ligar este dispositivo')),
      ]));
  }

  // ---------- Versão da app ----------
  function blocoVersao() {
    const b = el('button.simples', { onclick: async () => {
      b.disabled = true; b.textContent = 'A procurar…';
      const r = await procurar(true);
      if (r === 'nova' || r === 'sem') return location.reload();
      b.disabled = false; b.textContent = 'Atualizar';
      if (r === 'erro') aviso('Não consegui procurar uma versão nova. Vê se tens internet.', 'erro'); else aviso(`Já tens a versão mais recente, a ${versao}.`, 'bom');
    } }, 'Atualizar');
    return el('section.c-bloco', {}, el('div.c-cab', {}, el('h3', {}, `Versão ${versao}`), b), el('p.s', {}, `A app procura versões novas sozinha${vista ? `. Última vez às ${hora(vista)}` : ''}.`));
  }

  // Abre a mesma moeda e o mesmo tempo no TradingView
  function blocoTradingView() {
    const t = tradingView();
    return t && el('section.c-bloco', {}, el('div.c-cab', {}, el('h3', {}, 'TradingView'), el('a.simples', { href: t.url, target: '_blank', rel: 'noopener' }, `Abrir ${t.nome}`)), el('p.s', {}, 'Abre no teu TradingView a moeda e o tempo que tens no gráfico.'));
  }

  function blocoFim() {
    return el('section.c-bloco', {},
      el('div.c-cab', {}, el('span.s', {}, 'Recomeçar a simulação com 1\u00a0000\u00a0$ em cada corretora'), el('button.perigo', { onclick: async () => {
        if (await caixa.perguntar('Recomeçar a simulação', 'Apaga as posições, as ordens, as transferências e o histórico simulados, em todos os teus dispositivos.', 'Recomeçar', 'perigo')) { recomecarSimulacao(Object.fromEntries(estado.prefs.ativas.map((id) => [id, 1000]))); aviso('Simulação recomeçada.'); }
      } }, 'Recomeçar')),
      el('p.creditos', {}, `Lista de mercados das corretoras de ${mercadosDe ? new Date(mercadosDe).toLocaleDateString('pt-PT') : '–'}.`, el('br'),
        // O crédito que a licença da biblioteca do gráfico pede
        'Gráficos: TradingView Lightweight Charts™. Copyright © 2025 TradingView, Inc. ', el('a', { href: 'https://www.tradingview.com/', target: '_blank', rel: 'noopener' }, 'tradingview.com')));
  }

  let pendente = false;
  function desenhar() {
    if (!raiz.offsetParent && getComputedStyle(raiz).display === 'none') return; // escondida: desenha-se quando se abrir
    // Não se redesenha por baixo dos dedos de quem está a escrever
    const a = document.activeElement;
    if (a && corpo.contains(a) && a.matches('input[type=text]')) { pendente = true; return; }
    pendente = false;
    corpo.replaceChildren(...[blocoInstalar(), blocoBotoes(), blocoModo(), blocoCorretoras(), blocoServidor(), blocoSync(), blocoVersao(), blocoTradingView(), blocoFim()].filter(Boolean));
  }
  corpo.addEventListener('focusout', adiar(() => { if (pendente) desenhar(); }, 120));
  mudou.ouvir(desenhar); srv.servidor.mudou.ouvir(desenhar); sync.mudouSync.ouvir(desenhar); mudouInstalar.ouvir(desenhar);
  desenhar();
  return { desenhar, ligarCom, ligarEste };
}
