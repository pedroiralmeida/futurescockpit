// Aba Saldos: quanto há em cada corretora e em cada wallet, e passar USDC ou USDT de uma para outra.
//
// Na conta simulada, a transferência faz-se logo, com a comissão que a corretora cobra. Na conta real, a app não manda dinheiro: as
// chaves que ela conhece não podem levantar, de propósito. Mostra os passos, com o endereço e o valor prontos a copiar.
import { el, por as escrever, porClasse, porContas, dolar, dolarSinal, pct, num, lerNumero, naoPercebo, DINHEIRO, paraCampo, aviso, diaHora, limitar, botaoIcone } from './util.js';
import { CORRETORAS, IDS, moedasEm } from './corretoras.js';
import { estado, mudou, mudarPrefs, mudarSaldos } from './loja.js';
import * as sim from './conta.js';
import * as contas from './contas.js';
import * as srv from './servidor.js';
import { REDE, sitio, moedasEntre, contaEnvio, validarEnvio } from './envios.js';
import { wallets, eWallet, nomeConta, enderecoDe, curtoEndereco, guardarWallet, guardarDeposito, apagarWallet } from './wallets.js';

export const MAX_CORRETORAS = 3;
const TONS = ['#f2f4f6', '#8f98a7', '#5f6673', '#c3c9d2', '#454c5a', '#767e8c']; // cinzentos: não são ganho nem perda
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

export function ecraSaldos(raiz, { caixa }) {
  let visivel = false, aMudar = false, desenhado = '', lerRedeDepois = 0;
  const f = { de: '', para: '', moeda: 'USDC', valor: NaN };
  const { todas } = contas;
  const chave = (id) => ({ id, nome: nomeConta(id) });

  // ---------- Quanto há ----------
  const total = el('b.sa-grande'), nums = el('dl.sa-nums'), fita = el('div.sa-fita', { 'aria-hidden': 'true' });
  const lista = el('div.sa-lista'), mudar = el('button.simples', { type: 'button', onclick: () => { aMudar = !aMudar; desenhar(); } });
  const erroServidor = el('p.nota', { hidden: true });
  const linhas = new Map();
  function linhaDe(id) {
    if (linhas.has(id)) return linhas.get(id);
    const n = { ponto: el('i'), nome: el('b'), nota: el('small'), saldo: el('b'), parte: el('small'), livre: el('span'), livre2: el('small.sa-movel'), margem: el('span'), aberto: el('span'), taxas: el('span') };
    n.el = el('div.sa-linha', {}, el('div.sa-nome', {}, n.ponto, el('span', {}, n.nome, n.nota), eWallet(id) && botaoIcone('lapis', `Mudar a wallet ${nomeConta(id)}`, () => janelaWallet(id))), el('div.sa-n.sa-saldo', {}, n.saldo, n.parte, n.livre2), ...['livre', 'margem', 'aberto', 'taxas'].map((k) => el('div.sa-n.sa-pc', {}, n[k])));
    linhas.set(id, n);
    return n;
  }
  const por = (no, texto, classe) => { escrever(no, texto); if (classe !== undefined) porClasse(no, classe); };
  const estilo = (no, k, v) => { if (no.style[k] !== v) no.style[k] = v; };
  function numeros() {
    if (!visivel) return;
    const ids = todas(), t = contas.total(), soma = ids.reduce((s, id) => s + Math.max(0, contas.saldo(id)), 0);
    const livre = ids.reduce((s, id) => s + contas.livre(id), 0), margem = ids.reduce((s, id) => s + Math.max(0, contas.saldo(id) - contas.livre(id)), 0), aberto = ids.reduce((s, id) => s + (eWallet(id) ? 0 : contas.emAberto(id)), 0), emUso = contas.ativas();
    por(total, dolar(t));
    const d = nums.children;
    por(d[0].lastChild, dolar(livre)); por(d[1].lastChild, dolar(margem)); por(d[2].lastChild, margem || aberto ? dolarSinal(aberto) : dolar(0), aberto > 0.005 ? 'long' : aberto < -0.005 ? 'short' : '');
    ids.forEach((id, k) => {
      const n = linhas.get(id), s = contas.saldo(id), w = eWallet(id), ps = contas.posicoes().filter((p) => p.corretora === id), a = w ? 0 : contas.emAberto(id), presa = Math.max(0, s - contas.livre(id)), parte = soma > 0 ? Math.max(0, s) / soma : 0;
      if (!n) return;
      por(n.nome, nomeConta(id)); if (n.k !== k) { n.k = k; n.ponto.style.background = TONS[k % TONS.length]; }
      const lida = w && contas.real() && contas.naRede.get(id), cada = w && ['USDC', 'USDT'].map((m) => [m, contas.real() ? lida?.[m] ?? 0 : sim.saldoMoeda(id, m)]).filter(([, x]) => x > 0.005);
      const falta = !w || !contas.real() ? '' : !enderecoDe(id) ? 'sem endereço' : !lida ? 'a ler as redes' : lida.falhas.length ? `sem resposta da ${lida.falhas.join(' e da ')}` : '';
      por(n.nota, w ? [cada.length ? cada.map(([m, x]) => `${num(x, 2)} ${m}`).join(' + ') : falta ? '' : 'vazia', falta, curtoEndereco(enderecoDe(id))].filter(Boolean).join(', ') : [ps.length ? plural(ps.length, 'posição', 'posições') : emUso.includes(id) ? '' : 'já não está em uso', CORRETORAS[id].ue ? 'regulada na UE' : 'sem regulação na UE'].filter(Boolean).join(', '));
      por(n.saldo, dolar(s)); por(n.parte, soma > 0 ? pct(parte, 0) : ''); por(n.livre2, w || presa < 0.005 ? '' : `${dolar(contas.livre(id))} livres`);
      por(n.livre, dolar(contas.livre(id))); por(n.margem, w ? '–' : dolar(presa)); por(n.aberto, w || !ps.length ? '–' : dolarSinal(a), a > 0.005 ? 'long' : a < -0.005 ? 'short' : '');
      por(n.taxas, w || contas.real() ? '–' : dolar(sim.comissoesDe(id)));
      const b = fita.children[k]; if (b) estilo(b, 'flexGrow', String(Math.max(0.0001, Number(parte.toFixed(4)))));
    });
    form.contas();
  }

  // ---------- Escolher as corretoras ----------
  // As que a app compara em cada ordem, no máximo três. Na simulação, o saldo de cada uma pode escrever-se à mão.
  function escolherCorretoras() {
    const real = contas.real(), ativas = estado.prefs.ativas;
    const trocar = (id, i) => {
      if (!i.checked && ativas.length === 1) { i.checked = true; return aviso('Tem de ficar pelo menos uma.'); }
      if (i.checked && ativas.length >= MAX_CORRETORAS) { i.checked = false; return aviso(`São no máximo ${MAX_CORRETORAS}. Tira uma primeiro.`); }
      const o = contas.ocupada(id);
      if (!i.checked && o) { i.checked = true; return aviso(`Não dá para tirar já a ${nomeConta(id)}: ${o}.`); }
      mudarPrefs({ ativas: i.checked ? IDS.filter((x) => ativas.includes(x) || x === id) : ativas.filter((x) => x !== id) });
    };
    const ls = IDS.map((id) => {
      const c = CORRETORAS[id], usa = ativas.includes(id), i = el('input', { type: 'checkbox', checked: usa, onchange: () => trocar(id, i) });
      const s = el('input', { type: 'text', inputmode: 'decimal', 'aria-label': `Saldo na ${c.nome}`, value: paraCampo(sim.saldo(id), 2), onchange: () => {
        const x = lerNumero(s.value, DINHEIRO);
        if (!(x >= 0)) { s.value = paraCampo(sim.saldo(id), 2); return; }
        mudarSaldos({ [id]: x - (sim.saldo(id) - Number(estado.sim.saldos[id] || 0)) });
      } });
      const taxa = c.taxas.taker ? `${pct(c.taxas.taker, 3).replace(/0(?=\u202f)/, '')} a mercado` : 'sem comissão';
      return el('div.c-linha', {}, el('label.escolha', {}, i, el('span', {}, el('b', {}, c.nome), el('br'), el('small', {}, `${taxa}, ${moedasEm(id)} moedas, ${c.ue ? 'regulada na UE' : 'sem regulação na UE'}`))),
        !usa && !(contas.saldo(id) > 0.5) ? el('span') : real ? (srv.ligadas().includes(id) ? el('span', {}, dolar(contas.saldo(id))) : el('small', {}, c.real ? 'por ligar' : 'só na simulação')) : el('div.entrada', {}, s, el('span.fim', {}, '$')));
    });
    const folga = el('input', { type: 'text', inputmode: 'decimal', 'aria-label': 'Quanto aceitas pagar a mais', value: paraCampo(estado.prefs.folga * 100, 3), onchange: () => {
      const x = lerNumero(folga.value); mudarPrefs({ folga: Number.isFinite(x) ? limitar(x, 0, 1) / 100 : 0.0002 }); } });
    return [el('p.s', {}, `Escolhe até ${MAX_CORRETORAS}. Em cada ordem, a app compara o custo real nestas e usa a mais barata.`), ...ls,
      el('div.c-linha', {}, el('span', {}, 'Preferir uma regulada', el('br'), el('small', {}, 'se custar no máximo isto a mais, em % da posição')), el('div.entrada', {}, folga, el('span.fim', {}, '%')))];
  }

  // ---------- Wallets ----------
  function janelaWallet(id) {
    const w = id ? estado.wallets[id] : null, real = contas.real(), erro = el('p.o-erro');
    const campo = (rotulo, valor, extra = {}) => { const i = el('input', { type: 'text', autocomplete: 'off', spellcheck: 'false', 'aria-label': rotulo, value: valor, ...extra }); return { i, el: el('label.campo', {}, el('span.rotulo', {}, rotulo), el('div.entrada', {}, i)) }; };
    const nome = campo('Nome', w?.nome || '', { placeholder: 'por exemplo, Rabby' }), end = campo(real ? 'Endereço' : 'Endereço (opcional na simulação)', w?.endereco || '', { placeholder: '0x…' });
    const ms = real ? [] : ['USDC', 'USDT'].map((m) => ({ m, ...campo(`${m} simulados`, id ? paraCampo(sim.saldoMoeda(id, m), 2) : '', { inputmode: 'decimal', placeholder: '0' }) }));
    caixa.abrir(w ? `Wallet ${w.nome}` : 'Juntar uma wallet', [
      el('p.s', {}, 'O endereço é público e serve para a app ler o saldo e para o copiares. A chave da wallet nunca é precisa: não a escrevas em lado nenhum.'),
      nome.el, end.el, ms.length ? el('div.linha-2', {}, ...ms.map((x) => x.el)) : null, erro,
    ].filter(Boolean), [['Cancelar'], ...(w ? [['Tirar', () => { apagarWallet(id); aviso(`${w.nome} saiu da app. O dinheiro que lá está não muda.`); }, 'perigo']] : []), [w ? 'Guardar' : 'Juntar', async () => {
      const n = nome.i.value.trim(), a = end.i.value.trim(), ve = await import('./cadeia.js'), certo = a ? ve.enderecoCerto(a) : '';
      if (!n) { erro.textContent = 'Dá-lhe um nome.'; return false; }
      if (a && !certo) { erro.textContent = 'Esse endereço não está certo: tem de começar por 0x e ter 42 caracteres. Copia-o outra vez da wallet.'; return false; }
      if (real && !a) { erro.textContent = 'Falta o endereço.'; return false; }
      const mal = ms.find(({ i }) => i.value.trim() && !(lerNumero(i.value, DINHEIRO) >= 0));
      if (mal) { erro.textContent = naoPercebo(mal.i.value, `em ${mal.m}`); return false; }
      const novo = guardarWallet({ id, nome: n, endereco: certo });
      if (ms.length) mudarSaldos(Object.fromEntries(ms.map(({ m, i }) => { const x = lerNumero(i.value, DINHEIRO), k = `${novo}|${m}`; return [k, (x > 0 ? x : 0) - (sim.saldoMoeda(novo, m) - Number(estado.sim.saldos[k] || 0))]; })));
      lerRede(true);
      return true;
    }]]);
  }
  // Na conta real, o que as wallets têm vem das redes, de minuto a minuto
  async function lerRede(ja) {
    if (!contas.real() || (!ja && Date.now() < lerRedeDepois)) return;
    lerRedeDepois = Date.now() + 60000;
    const { saldosDe, juntarLeitura } = await import('./cadeia.js');
    await Promise.all(wallets().filter((w) => w.endereco).map(async ({ id, endereco }) => {
      const x = await saldosDe(endereco), antes = contas.naRede.get(id);
      if (enderecoDe(id) === endereco) contas.naRede.set(id, { ...juntarLeitura(antes?.endereco === endereco ? antes : null, x), endereco }); // o que havia noutro endereço não é o que há neste
    }));
    numeros();
  }

  // ---------- Transferir ----------
  const form = (() => {
    const sel = (rotulo, k) => { const s = el('select', { 'aria-label': rotulo, onchange: () => { const antes = f[k], outro = k === 'de' ? 'para' : 'de'; f[k] = s.value; if (f[outro] === f[k]) f[outro] = antes; desenha(); } }); return { s, el: el('div.campo', {}, el('span.rotulo', {}, rotulo), el('div.entrada.com-lista', {}, s)) }; };
    const de = sel('De', 'de'), para = sel('Para', 'para');
    const virar = el('button.icone.sa-virar', { type: 'button', title: 'Trocar o sentido', 'aria-label': 'Trocar o sentido', onclick: () => { [f.de, f.para] = [f.para, f.de]; desenha(); } });
    virar.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 4v15M4.500 15.500L8 19l3.500-3.500M16 20V5M12.500 8.500L16 5l3.500 3.500"/></svg>';
    const seg = el('div.seg', { role: 'radiogroup', 'aria-label': 'Moeda' }), valor = el('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: '–', 'aria-label': 'Quanto passar', oninput: () => { f.valor = lerNumero(valor.value, DINHEIRO); contasDoEnvio(); } });
    const fim = el('span.fim'), livre = el('span.sa-livre'), partes = el('div.fichas', {}, ...[0.25, 0.5, 0.75, 1].map((x) => el('button', { type: 'button', onclick: () => { f.valor = Math.floor(contas.livreMoeda(f.de, f.moeda) * x * 100) / 100; valor.value = paraCampo(f.valor, 2); contasDoEnvio(); } }, pct(x, 0))));
    const dl = el('dl.contas'), erro = el('p.o-erro'), botao = el('button.cta', { type: 'button', onclick: () => enviar() });
    const caixaEl = el('div.sa-form', {}, el('h2', {}, 'Transferir'), el('div.sa-dois', {}, de.el, virar, para.el), seg,
      el('div.campo', {}, el('div.sa-rotulo', {}, el('span.rotulo', {}, 'Quanto'), livre), el('div.entrada', {}, valor, fim), partes), dl, erro, botao);

    // Quanto pode sair de uma conta para o outro lado, na moeda em que tem mais
    const maisLivre = (id) => Math.max(0, ...(f.para && f.para !== id ? moedasEntre(id, f.para) : sitio(id).moedas).map((m) => contas.livreMoeda(id, m)));
    let opcoes = '';
    function desenha() {
      const ids = todas(), marca = JSON.stringify(ids.map(chave));
      if (!ids.includes(f.de)) f.de = ids.filter((x) => x !== f.para).sort((a, b) => maisLivre(b) - maisLivre(a))[0] || '';
      if (!ids.includes(f.para) || f.para === f.de) f.para = ids.filter((x) => x !== f.de).sort((a, b) => contas.saldo(a) - contas.saldo(b))[0] || '';
      for (const [x, k] of [[de, 'de'], [para, 'para']]) { if (marca !== opcoes) x.s.replaceChildren(...ids.map(chave).map((c) => el('option', { value: c.id }, c.nome))); x.s.value = f[k]; }
      opcoes = marca;
      const ms = f.de && f.para ? moedasEntre(f.de, f.para) : ['USDC'];
      // De uma wallet só com USDT, começa por aí
      if (!ms.includes(f.moeda) || !(contas.livreMoeda(f.de, f.moeda) > 0)) f.moeda = ms.find((m) => contas.livreMoeda(f.de, m) > 0) || ms[0];
      seg.hidden = ms.length < 2;
      seg.replaceChildren(...ms.map((m) => el('button', { type: 'button', role: 'radio', 'aria-checked': String(m === f.moeda), onclick: () => { f.moeda = m; desenha(); } }, m)));
      fim.textContent = f.moeda;
      contasDoEnvio();
    }
    function contasDoEnvio() {
      const ids = todas(), real = contas.real();
      if (ids.length < 2) { dl.replaceChildren(); erro.textContent = 'Com uma conta só não há para onde passar dinheiro. Junta uma corretora ou uma wallet.'; botao.disabled = true; botao.textContent = 'Transferir'; return; }
      const ha = contas.livreMoeda(f.de, f.moeda), v = f.valor > 0 ? f.valor : 0, c = contaEnvio({ de: f.de, para: f.para, valor: v });
      escrever(livre, `${dolar(ha)} livres`);
      // Uma wallet pode ter dinheiro só na moeda que o outro lado não recebe
      const outra = eWallet(f.de) && !(ha > 0.005) && ['USDC', 'USDT'].find((m) => contas.livreMoeda(f.de, m) > 0.5);
      const e = outra ? `Na ${nomeConta(f.de)} tens ${outra}, e a ${nomeConta(f.para)} só recebe ${f.moeda}. Troca-o primeiro na wallet.` : v ? validarEnvio({ ...f, valor: v, livre: ha }, nomeConta) : '';
      porContas(dl, [
        v > 0 && [`Chegam à ${nomeConta(f.para)}`, `${num(c.chega, 2)} ${f.moeda}`],
        [c.gas ? 'Gás da rede' : `Comissão da ${nomeConta(f.de)}`, c.gas ? 'uns cêntimos, em ETH' : dolar(c.taxa)],
        ['Rede', REDE], [real ? 'Demora' : 'Demora, com dinheiro a sério', `cerca de ${c.minutos} min`],
      ].filter(Boolean));
      escrever(erro, e);
      botao.disabled = !v || !!e;
      escrever(botao, real ? 'Ver os passos' : v ? `Transferir ${dolar(v)}` : 'Transferir');
    }
    function enviar() {
      if (contas.real()) return passos();
      try {
        const t = sim.transferir({ ...f }, nomeConta);
        aviso(`${dolar(t.valor - t.taxa)} na ${nomeConta(t.para)}.`, 'bom');
        f.valor = NaN; valor.value = ''; contasDoEnvio();
      } catch (e) { erro.textContent = e.message; }
    }
    return { el: caixaEl, desenha, contas: contasDoEnvio, por(x) { // sem dizer de onde, sai da conta com mais dinheiro livre, no máximo o que lá houver
      Object.assign(f, { de: '' }, x); desenha(); f.valor = Math.min(f.valor, Math.floor(contas.livreMoeda(f.de, f.moeda) * 100) / 100); valor.value = paraCampo(f.valor, 2); contasDoEnvio(); caixaEl.scrollIntoView({ block: 'nearest' }); if (!matchMedia('(pointer: coarse)').matches) valor.focus(); } };
  })();

  // Na conta real: o que fazer em cada sítio, com tudo pronto a copiar
  function passos() {
    const c = contaEnvio(f), erro = el('p.o-erro'), deW = eWallet(f.de), paraW = eWallet(f.para);
    const copiar = (texto, que) => async () => { try { await navigator.clipboard.writeText(texto()); aviso(`${que} copiado.`, 'bom'); } catch { aviso('Não deu para copiar.', 'erro'); } };
    // Só se guarda e só se deixa copiar um endereço bem escrito: mandar para um errado é perder o dinheiro
    const ver = async () => {
      const certo = (await import('./cadeia.js')).enderecoCerto(i.value);
      erro.textContent = certo ? '' : i.value.trim() ? 'Esse endereço não está certo. Copia-o outra vez.' : 'Falta o endereço de destino.';
      if (certo) { i.value = certo; if (paraW) guardarWallet({ ...estado.wallets[f.para], endereco: certo }); else guardarDeposito(f.para, certo); }
      return certo;
    };
    const i = el('input', { type: 'text', autocomplete: 'off', spellcheck: 'false', placeholder: '0x…', value: enderecoDe(f.para), 'aria-label': 'Endereço de destino', onchange: ver });
    const link = (id) => el('a.ligacao', { href: sitio(id).site, target: '_blank', rel: 'noopener' }, nomeConta(id)), porWallet = !!sitio(f.para).wallet;
    const li = (...x) => el('li', {}, el('span', {}, ...x));
    caixa.abrir(`${nomeConta(f.de)} para ${nomeConta(f.para)}`, [
      el('ol.passos', {}, ...[
        paraW ? li(`Confirma em baixo o endereço da ${nomeConta(f.para)}.`)
          : porWallet ? li('A ', link(f.para), ' recebe a partir da wallet com que lá entras. Cola em baixo o endereço dela. Se lá entras com o email, é o endereço que aparece em Deposit.')
            : li('Na ', link(f.para), `, pede um depósito de ${f.moeda} pela ${REDE} e cola em baixo o endereço que ela der. Fica guardado para a próxima.`),
        deW ? li(`Na wallet ${nomeConta(f.de)}, envia ${f.moeda} pela ${REDE} para esse endereço.`)
          : sitio(f.de).wallet ? li('Na ', link(f.de), `, carrega em Withdraw e levanta ${f.moeda} pela ${REDE} para esse endereço. Se só der para levantar para a tua wallet, manda-o daí a seguir.`)
            : li('Na ', link(f.de), `, pede um levantamento de ${f.moeda} pela ${REDE} para esse endereço.`),
        !paraW && porWallet && li('Quando chegar à tua wallet, volta à ', link(f.para), ', carrega em Deposit e confirma na wallet.'),
        f.para === 'kraken' && li('Quando chegar à Kraken, passa-o da conta Spot para a de Futuros.'),
        li(`Chegam cerca de ${num(c.chega, 2)} ${f.moeda}, em uns ${c.minutos} minutos.`)].filter(Boolean)),
      el('label.campo', {}, el('span.rotulo', {}, 'Endereço de destino'), el('div.entrada', {}, i, el('button.mini', { type: 'button', onclick: async () => { if (await ver()) copiar(() => i.value, 'Endereço')(); } }, 'Copiar'))),
      el('div.campo', {}, el('span.rotulo', {}, 'Quanto'), el('div.entrada', {}, el('input', { type: 'text', readonly: true, value: `${paraCampo(f.valor, 2)}`, 'aria-label': 'Valor' }), el('span.fim', {}, f.moeda), el('button.mini', { type: 'button', onclick: copiar(() => paraCampo(f.valor, 2), 'Valor') }, 'Copiar'))),
      el('p.s', {}, 'Da primeira vez, manda uma quantia pequena (10 $ chegam) e só depois o resto.'), erro,
    ], [['Fechar']]);
  }

  // ---------- O que já se passou ----------
  const historico = el('div.sa-hist');
  let ver = 6;
  function desenharHistorico() {
    const ts = contas.real() ? [] : sim.transferencias();
    historico.hidden = !ts.length;
    historico.replaceChildren(el('h3', {}, 'Transferências'), ...ts.slice(0, ver).map((t) => el('div.fechada', {}, el('span', {}, el('b', {}, nomeConta(t.de)), ' para ', el('b', {}, nomeConta(t.para))), el('b', {}, `${num(t.valor - t.taxa, 2)} ${t.moeda}`), el('span.s', {}, diaHora(t.t)), el('span.s', {}, t.taxa ? `comissão ${dolar(t.taxa)}` : ''))),
      ...(ts.length > ver ? [el('button.simples', { type: 'button', onclick: () => { ver += 20; desenharHistorico(); } }, 'Ver mais')] : []));
  }

  for (const [n] of [['Livre'], ['Em margem'], ['Em aberto']]) nums.append(el('div', {}, el('dt', {}, n), el('dd')));
  const cab = el('div.sa-linha.sa-cab.sa-pc', { 'aria-hidden': 'true' }, ...['', 'Saldo', 'Livre', 'Em margem', 'Em aberto', 'Comissões, 30 dias'].map((t) => el('span', {}, t)));
  raiz.append(
    el('div.sa-esq', {}, el('div.sa-topo', {}, el('span.rotulo', {}, 'Valor total'), total, nums, fita), erroServidor,
      el('div.sa-titulo', {}, el('h2', {}, 'Contas'), mudar), lista),
    el('div.sa-dir', {}, form.el, historico));

  function desenhar() {
    if (!visivel) return;
    const a = document.activeElement;
    if (a && lista.contains(a) && a.matches('input[type=text]')) return; // não se redesenha por baixo de quem está a escrever
    const ids = todas(), s = srv.servidor.erro, marca = JSON.stringify([ids.map(chave), aMudar, contas.real(), estado.prefs.ativas, aMudar && estado.sim.saldos, aMudar && estado.prefs.folga]);
    erroServidor.hidden = !contas.real() || !s; erroServidor.textContent = s || '';
    mudar.textContent = aMudar ? 'Pronto' : 'Mudar';
    if (marca !== desenhado) {
      desenhado = marca;
      for (const id of linhas.keys()) if (!ids.includes(id)) linhas.delete(id);
      fita.replaceChildren(...ids.map((_, k) => { const i = el('i'); i.style.background = TONS[k % TONS.length]; return i; }));
      lista.replaceChildren(...(aMudar ? escolherCorretoras() : [cab, ...ids.map((id) => linhaDe(id).el)]), el('button.a-ligar.sa-juntar', { type: 'button', onclick: () => janelaWallet() }, '+ Juntar uma wallet'));
    }
    desenharHistorico(); form.desenha(); numeros();
  }
  lista.addEventListener('focusout', () => setTimeout(desenhar, 120));
  mudou.ouvir((origem) => { if (origem !== 'desenho' && origem !== 'visto') desenhar(); }); srv.servidor.mudou.ouvir(desenhar);
  return {
    numeros,
    mostrar(sim2, pedido) {
      visivel = sim2;
      if (!sim2) { aMudar = false; return; }
      desenhado = ''; desenhar(); lerRede();
      if (pedido?.mudar) { aMudar = true; desenhar(); } else if (pedido) form.por(pedido);
    },
  };
}
