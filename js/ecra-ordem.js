// Bilhete de ordem: lado, tamanho, alavancagem, stop, alvo e em que corretora fica mais barato.
import { el, por, porClasse, porAtributo, porFilhos, porContas, mira, num, preco, dolar, dolarSinal, pct, pctSinal, lerNumero, naoPercebo, DINHEIRO, paraCampo, casasDoPreco, aviso } from './util.js';
import { CORRETORAS, corretorasDe, mercadoEm, nomeCorretora, seguirLivro, taxasDe } from './corretoras.js';
import { escolher as escolherCorretora, meio } from './rota.js';
import { estado } from './loja.js';
import { precoLiquidacao, comReforco, stopTarde, jaSaiu, validarSaidas, paraLa } from './conta.js';
import * as contas from './contas.js';
import { regua } from './regua.js';
import { grupoSaidas, repartir, NOMES } from './saidas.js';

const eLista = (v) => (v.length > 1 ? `${v.slice(0, -1).join(', ')} e ${v.at(-1)}` : v[0]);

export function ecraOrdem(raiz, { grafico, precoAtual, confirmar, abriu, esconder, usar, transferir }) {
  const f = { moeda: '', lado: 'long', tipo: 'mercado', tam: 'valor', quanto: NaN, alav: estado.prefs.alav, preco: NaN, corretora: 'auto' };
  let livros = {}, parar = [], visivel = false, escolha = null, aEnviar = false, mexido = 0; // mexido: quando se escreveu no bilhete pela última vez

  // ---------- Peças ----------
  const segmento = (nome, opcoes, campo, classe = 'seg') => {
    const s = el(`div.${classe}`, { role: 'radiogroup', 'aria-label': nome });
    for (const [v, t, cls] of opcoes) s.append(el(`button${cls ? '.' + cls : ''}`, { role: 'radio', dataset: { v }, onclick: () => { f[campo] = v; if (campo === 'tam') mudouTamanho(); atualizar(); } }, t));
    s.marcar = () => { for (const b of s.children) porAtributo(b, 'aria-checked', b.dataset.v === f[campo]); };
    return s;
  };
  const sLado = segmento('Direção', [['long', 'Long', 'long'], ['short', 'Short', 'short']], 'lado', 'seg.lado');
  const sTipo = segmento('Tipo de ordem', [['mercado', 'A mercado'], ['limite', 'Limite']], 'tipo', 'abas');
  const sTam = segmento('Como definir o tamanho', [['valor', 'Valor'], ['margem', 'Margem'], ['risco', 'Risco']], 'tam');

  const entrada = (campo, { fim, noGrafico, rotulo }) => {
    const i = el('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', 'aria-label': rotulo, placeholder: '–', oninput: () => { f[campo] = lerNumero(i.value, campo === 'preco' ? precoLivre() : DINHEIRO); mexido = Date.now(); atualizar(); } });
    const txt = el('span.fim', {}, fim || '');
    const caixa = el('div.entrada', {}, i, txt, noGrafico && mira(() => noGraficoPara(rotulo.toLowerCase(), (px) => { ePreco.por(px); atualizar(); })));
    return { caixa, i, txt, por: (x) => { i.value = paraCampo(x, casas()); f[campo] = lerNumero(i.value); } }; // conta o que está escrito, já arredondado
  };
  const casas = () => casasDoPreco(ref() || 1);
  const ePreco = entrada('preco', { rotulo: 'Preço da ordem limite', noGrafico: true });
  const eQuanto = entrada('quanto', { fim: '$', rotulo: 'Tamanho em dólares' });
  // Os stops e os alvos: cada um com o preço e a parte da posição que fecha
  const sai = Object.fromEntries(['stop', 'alvo'].map((q) => [q, grupoSaidas(q, { casas: () => casas(), perto: () => precoLivre(), mudou: () => { mexido = Date.now(); atualizar(); },
    aoEscolher: (l) => noGraficoPara(`o preço do ${q}`, (px) => sai[q].porPreco(l, px)), nota: (l) => notaDe(l) })]));
  const cPreco = el('div.campo', {}, el('span.rotulo', {}, 'Preço da ordem'), ePreco.caixa);
  const fQuanto = el('div.fichas');

  const alcance = el('input', { type: 'range', min: 1, max: 10, step: 1, 'aria-label': 'Alavancagem', oninput: () => { f.alav = Number(alcance.value); atualizar(); } });
  const vAlav = el('output', {}, '');
  const lCorretoras = el('div.corretoras', { role: 'radiogroup', 'aria-label': 'Corretora' });
  const razao = el('p.o-razao'), erro = el('p.o-erro', { role: 'status' }), resolver = el('button.simples', { type: 'button', hidden: true }), dl = el('dl.contas'), r = regua();
  const botao = el('button.cta', { onclick: enviar, onpointerdown: () => contas.adiantar(escolha?.id, f.moeda) });
  const titulo = el('h2');

  raiz.append(
    el('div.o-topo', {}, titulo, el('button.simples', { onclick: esconder }, 'Fechar')),
    el('div.o-corpo', {}, sLado, sTipo, cPreco,
      el('div.campo', {}, sTam, eQuanto.caixa, fQuanto),
      el('div.alav', {}, el('span.rotulo', {}, 'Alavancagem'), alcance, vAlav),
      el('div.linha-2', {}, sai.stop.el, sai.alvo.el),
      r.el,
      el('div.campo', {}, el('span.rotulo', {}, 'Corretora, com o custo de abrir e fechar'), lCorretoras, razao), dl),
    el('div.o-fim', {}, erro, resolver, botao));

  // ---------- Contas ----------
  const sinal = () => (f.lado === 'long' ? 1 : -1);
  const precoLivre = () => { const v = Object.values(livros).map(meio).filter(Number.isFinite); return v.length ? (Number.isFinite(meio(livros[escolha?.id])) ? meio(livros[escolha.id]) : v[0]) : precoAtual(); };
  const ref = () => (f.tipo === 'limite' && f.preco > 0 ? f.preco : precoLivre());
  function valor() {
    if (!(f.quanto > 0)) return 0;
    if (f.tam === 'valor') return f.quanto;
    if (f.tam === 'margem') return f.quanto * f.alav;
    // Pelo risco: o que se perde se todos os stops dispararem. Só dá se eles, juntos, fecharem a posição toda.
    const rs = repartir(sai.stop.ler()), r = ref();
    if (cobre(rs) < 0.9995 || !(r > 0)) return 0;
    return f.quanto / (rs.reduce((s, [px, parte]) => s + parte * Math.abs(r - px), 0) / r + 0.001); // 0,1% para as duas comissões
  }
  const cobre = (rs) => rs.reduce((s, x) => s + x[1], 0);
  // Por baixo de um stop ou de um alvo parcial: que parte fecha e, já havendo tamanho, quanto dá
  let resultado = () => null;
  function notaDe(l) {
    const ls = sai[l.que].linhas;
    if (!(l.preco > 0) || (ls.length === 1 && l.parte >= 0.9995)) return '';
    const outras = ls.filter((x) => x !== l && x.parte < 0.9995).reduce((s, x) => s + x.parte, 0), parte = l.parte >= 0.9995 ? Math.max(0, 1 - outras) : l.parte, d = resultado(l.preco, parte);
    return `Fecha ${pct(parte, 0)}${d === null ? '' : `: ${dolarSinal(d)}`}`;
  }
  const disponiveis = () => contas.ativas().filter((id) => mercadoEm(id, f.moeda));

  function mudouTamanho() {
    const p = estado.prefs, total = disponiveis().reduce((s, id) => Math.max(s, contas.saldo(id)), 0);
    const fichas = f.tam === 'risco' ? [0.5, 1, 2, 3].map((x) => [`${num(x, x % 1 ? 1 : 0)} %`, (total * x) / 100]) : f.tam === 'margem' ? [5, 10, 25, 50].map((x) => [`${x} %`, (total * x) / 100]) : [100, 250, 500, 1000].map((x) => [`${x}`, x]);
    fQuanto.replaceChildren(...fichas.map(([t, x]) => el('button', { onclick: () => { f.quanto = x; eQuanto.i.value = paraCampo(x, 2); atualizar(); } }, t)));
    eQuanto.i.setAttribute('aria-label', { valor: 'Valor da posição', margem: 'Margem a usar', risco: 'Quanto aceitas perder no stop' }[f.tam]);
    if (f.tam === 'risco' && !(f.quanto > 0) && total) { f.quanto = (total * p.risco) / 100; eQuanto.i.value = paraCampo(f.quanto, 2); }
  }

  function atualizar() {
    if (aSeguir() !== seguidos) seguir();
    for (const s of [sLado, sTipo, sTam]) s.marcar();
    const ids = disponiveis(), pedido = valor(), p = ref(); // pedido: o valor da posição com a alavancagem que se escolheu
    cPreco.hidden = f.tipo !== 'limite';
    // Sem preço na ordem limite, sugere-se o atual. Nunca enquanto se escreve: o "0" e o "0,0" de um 0,09601 ainda valem zero. E nunca por cima de
    // um engano: a ordem ia ao preço de agora, em vez do que se queria.
    const mau = f.tipo === 'limite' && ePreco.i.value.trim() && !(f.preco >= 0) ? naoPercebo(ePreco.i.value, 'no preço da ordem') : '';
    if (f.tipo === 'limite' && !(f.preco > 0) && !mau && document.activeElement !== ePreco.i && precoLivre()) ePreco.por(precoLivre());
    const manual = f.corretora !== 'auto' && ids.includes(f.corretora) ? f.corretora : null;
    const teto = Math.max(0, ...(manual ? [manual] : ids).map((id) => mercadoEm(id, f.moeda).lev)) || 10;
    if (f.alav > teto) f.alav = teto;
    if (Number(alcance.max) !== teto) alcance.max = teto;
    if (Number(alcance.value) !== f.alav) alcance.value = f.alav;
    const cheia = `${teto > 1 ? ((f.alav - 1) / (teto - 1)) * 100 : 100}%`; if (alcance.style.getPropertyValue('--p') !== cheia) alcance.style.setProperty('--p', cheia);
    por(titulo, `Abrir ${f.lado} em ${f.moeda}`);

    escolha = escolherCorretora({ livros, ativas: ids, livre: contas.livre, grafico: precoAtual(), posicoes: contas.posicoes(), folga: estado.prefs.folga, ordem: { moeda: f.moeda, lado: f.lado, valor: pedido, margem: f.tam === 'margem' ? f.quanto : 0, alav: f.alav, tipo: f.tipo } });
    if (manual) { const x = escolha.lista.find((y) => y.id === manual); Object.assign(escolha, { id: x && !x.nao ? manual : null, razao: x?.nao ? `${nomeCorretora(manual)}: ${x.nao}.` : `Escolhida por ti.${x?.menos ? ` Vai a ${x.alav}x, o máximo dela.` : ''}` }); }
    desenharCorretoras(ids, pedido, manual);

    // A corretora que vai receber a ordem, com o valor e a alavancagem com que a ordem lá entra: a dela pode não chegar à que se pediu
    const id = escolha.id || manual || ids[0], m = id && mercadoEm(id, f.moeda), x = escolha.lista.find((y) => y.id === id), v = x?.valor ?? pedido, alav = x?.alav ?? f.alav;
    por(vAlav, escolha.id && x?.menos ? `${f.alav}x, mas ${alav}x na ${nomeCorretora(id)}` : `${f.alav}x`);
    const entradaPx = f.tipo === 'limite' ? p : x?.custo?.preco || p;
    // Num reforço as duas passam a ser uma só, e a liquidação é a da posição toda. Na conta real fica com a alavancagem que ela já tem.
    const ja = m && contas.posicoes().find((q) => q.moeda === f.moeda && q.lado === f.lado && q.corretora === id && !(f.tipo === 'limite' && jaSaiu(q, p, contas.liquidacao(q), contas.stops(q))));
    const liq = m && p ? precoLiquidacao(comReforco(ja, { lado: f.lado, corretora: id, moeda: f.moeda, valor: v, alav: ja && contas.real() ? ja.alav : alav }, entradaPx)) : 0;
    const tarde = stopTarde(ja, liq, ja && contas.stops(ja));
    const S = sai.stop.ler(), A = sai.alvo.ler(), rS = repartir(S), rA = repartir(A), ultimo = (rs, s) => (rs.length ? rs.map((x) => x[0]).sort((a, b) => s * sinal() * (a - b))[0] : null);
    r.atualizar({ lado: f.lado, entrada: entradaPx, atual: p, stop: ultimo(rS, 1) ?? ja?.stop, alvo: ultimo(rA, -1) ?? ja?.alvo, liq, casas: casas() });

    const taxas = id ? taxasDe(id, f.moeda) : { maker: 0, taker: 0 }, tAbrir = f.tipo === 'limite' ? taxas.maker : taxas.taker;
    // O que dá fechar uma parte da posição a esse preço, já com a comissão de a abrir e a de a fechar
    const em = (px, parte = 1) => (px > 0 && v ? ((sinal() * (px - entradaPx)) / entradaPx - tAbrir - (px / entradaPx) * taxas.taker) * v * parte : null);
    const somar = (rs) => (rs.length && v ? rs.reduce((s, [px, parte]) => s + em(px, parte), 0) : null), perde = somar(rS), ganha = somar(rA);
    const quantos = (rs, um, varios) => `${rs.length > 1 ? varios : um}${cobre(rs) < 0.9995 ? ` (${pct(cobre(rs), 0)} da posição)` : ''}`;
    resultado = v > 0 ? em : () => null;
    const doJa = ja?.stop > 0 && !(S.cheio > 0) && !tarde; // sem outro stop, vale o da posição que já lá está
    const { custo } = x || {};
    porContas(dl, [
      v > 0 && ['Posição', `${dolar(v)} com ${dolar(v / alav)} de margem`],
      custo && ['Custo de abrir e fechar', `${dolar(custo.total)} (${pct(custo.total / v, 3)})`],
      perde !== null ? [quantos(rS, 'Se bater no stop', 'Se bater nos stops todos'), dolarSinal(perde), 'short'] : v > 0 && (doJa ? [`Se bater no stop que já tens (${preco(ja.stop, casas())})`, dolarSinal(em(ja.stop)), 'short'] : ['Sem stop, podes perder até', dolar(v / alav), 'short']),
      ganha !== null && [quantos(rA, 'Se chegar ao alvo', 'Se chegar aos alvos todos'), dolarSinal(ganha), 'long'],
      perde < 0 && ganha > 0 && ['Ganho por dólar arriscado', num(ganha / -perde, 2) + ' $'],
      liq > 0 && [ja ? 'Liquidação da posição toda' : 'Liquidação aproximada', `${preco(liq, casas())} (${pctSinal(liq / entradaPx - 1, 1)})`],
    ].filter(Boolean));

    // Porque é que nenhuma corretora serve: o motivo de cada uma
    const porque = () => {
      const ls = escolha.lista.filter((y) => y.nao);
      if (!Object.keys(livros).length || !ls.length) return '';
      if (ls.every((y) => y.falta)) return `São precisos ${dolar(Math.min(...ls.map((y) => y.precisa)))} livres numa corretora. Tens ${eLista(ls.map((y) => `${dolar(contas.livre(y.id))} na ${nomeCorretora(y.id)}`))}.`;
      return ls.length === 1 ? `${nomeCorretora(ls[0].id)}: ${ls[0].nao}.` : ['Nenhuma corretora aceita esta ordem.', ...ls.map((y) => `${nomeCorretora(y.id)}: ${y.nao}.`)].join('\n');
    };
    let e = '', faz = null; // faz: [texto, função] do botão que resolve o que falta
    const onde = corretorasDe(f.moeda), curta = !escolha.id && escolha.lista.find((y) => y.falta > 0 && (!manual || y.id === manual)); // só falta dinheiro lá
    const haFora = curta && contas.todas().some((c) => c !== curta.id && contas.livre(c) > curta.falta + 1); // e há noutra conta
    if (!f.moeda) e = '';
    else if (!ids.length) {
      e = onde.length ? `${f.moeda} não existe nas corretoras que estás a usar. Existe na ${onde.map(nomeCorretora).join(' e na ')}.` : `Nenhuma corretora da app negoceia ${f.moeda}. Podes vê-la no gráfico, mas não abrir posição.`;
      const serve = onde.find((id) => !contas.real() || CORRETORAS[id].real);
      if (serve) faz = [`Usar a ${nomeCorretora(serve)}`, () => usar(serve, f.moeda)];
      else if (onde.length) e += ' Por agora, a app só negoceia lá na conta simulada.';
    }
    else if (mau || S.erro || A.erro) e = mau || S.erro || A.erro;
    else if (v > 0 && p) e = (f.tipo === 'limite' && paraLa(f.lado, p, precoLivre())) || [...rS.map(([stop]) => ({ stop })), ...rA.map(([alvo]) => ({ alvo }))].map((x) => validarSaidas(f.lado, entradaPx, x, liq)).find(Boolean) || (!(S.cheio > 0) && tarde) || (!escolha.id && (manual ? escolha.razao : porque()));
    else if (f.tam === 'risco' && f.quanto > 0 && cobre(rS) < 0.9995) e = rS.length ? 'Para calcular o tamanho pelo risco, os stops têm de fechar a posição toda.' : 'Para calcular o tamanho pelo risco, define o stop.';
    if (!faz && haFora && !S.erro && !A.erro) faz = [`Passar dinheiro para a ${nomeCorretora(curta.id)}`, () => transferir({ para: curta.id, valor: Math.ceil(curta.falta + 1) })];
    por(erro, e || ''); erro.hidden = !e;
    resolver.hidden = !faz; if (faz) { por(resolver, faz[0]); resolver.onclick = faz[1]; }
    porClasse(botao, `cta ${f.lado}`);
    por(botao, aEnviar ? 'A enviar…' : f.tipo === 'limite' ? `Pôr ordem ${f.lado} em ${f.moeda}` : `Abrir ${f.lado} em ${f.moeda}`);
    botao.disabled = aEnviar || !!e || !(v > 0) || !escolha.id;
    sai.stop.acertar(); sai.alvo.acertar();
    // As linhas no gráfico, e o que as etiquetas de arrastar precisam de saber desta ordem. por(que, preço, n) muda o campo; sem preço,
    // tira-o.
    const ls = ['stop', 'alvo'].flatMap((q) => sai[q].linhas.map((l, n) => ({ que: q, preco: l.preco, parte: l.parte, n }))).filter((x) => x.preco > 0);
    if (f.tipo === 'limite' && f.preco > 0) ls.push({ que: 'ordem', preco: f.preco });
    grafico.rascunho?.(ls.map((x) => ({ preco: x.preco, cor: { stop: 'short', alvo: 'long', ordem: 'texto' }[x.que], texto: NOMES[x.que] || 'Ordem', tracejada: true })), p > 0 && { moeda: f.moeda, lado: f.lado, entrada: entradaPx, liq, linhas: ls, resultado: em,
      por(que, px, n) {
        if (que === 'ordem') { ePreco.por(px ?? NaN); return atualizar(); }
        const g = sai[que], l = g.linhas[n];
        if (!l) return;
        if (px > 0) g.porPreco(l, px); else l.tirar.click();
      } });
  }

  // As linhas são sempre as mesmas e só muda o que está escrito nelas: se fossem refeitas a cada preço, um toque dado
  // nesse instante perdia-se.
  const linhas = new Map();
  function linhaDe(id) {
    if (!linhas.has(id)) {
      const nome = el('span.c-nome', {}, id === 'auto' ? 'Automática, a mais barata' : nomeCorretora(id)), nota = el('small'), custo = el('span.c-custo');
      linhas.set(id, { e: el('button.corretora', { role: 'radio', onclick: () => { f.corretora = id; atualizar(); } }, el('i'), el('span', {}, nome, nota), custo), nota, custo });
    }
    return linhas.get(id);
  }
  function desenharCorretoras(ids, v, manual) {
    const ordem = ids.length ? ['auto', ...escolha.lista.map((x) => x.id)] : [];
    for (const id of ordem) {
      const l = linhaDe(id), x = escolha.lista.find((y) => y.id === id), mao = manual === id, auto = !manual && (id === 'auto' || id === escolha.id);
      porClasse(l.e, `corretora${auto ? ' escolhida' : ''}${mao ? ' a-mao' : ''}${x?.nao ? ' nao' : ''}`);
      porAtributo(l.e, 'aria-checked', mao || (id === 'auto' && !manual));
      por(l.nota, x?.nao || (x?.menos ? `a ${x.alav}x, o máximo dela` : '')); l.nota.hidden = !l.nota.textContent;
      por(l.custo, x?.custo ? dolar(x.custo.total) : x && livros[id] === undefined ? '…' : '');
    }
    porFilhos(lCorretoras, ordem.map((id) => linhas.get(id).e));
    lCorretoras.hidden = !ids.length;
    por(razao, v > 0 ? escolha.razao : ids.length ? 'Escreve um tamanho para comparar os custos.' : '');
  }

  // ---------- Livros de ordens ----------
  // As corretoras em que se pode abrir mudam com a app aberta (o servidor só diz as que tem ligadas depois de responder): seguem-se sempre as de agora
  let seguidos = '';
  const aSeguir = () => (visivel && f.moeda ? `${f.moeda}|${disponiveis()}` : '');
  function seguir() {
    for (const p of parar) p();
    parar = []; seguidos = aSeguir();
    if (!seguidos) return;
    const moeda = f.moeda;
    for (const id of disponiveis()) parar.push(seguirLivro(id, moeda, (l) => { if (moeda !== f.moeda) return; livros[id] = l; atualizar(); }));
  }

  async function noGraficoPara(que, por) {
    const px = await grafico.pedirPreco(`${matchMedia('(pointer: coarse)').matches ? 'Toca' : 'Clica'} no gráfico para escolher: ${que}`);
    if (px > 0) por(px);
  }

  async function enviar() {
    const S = sai.stop.ler(), A = sai.alvo.ler();
    const { valor: v, alav } = escolha.lista.find((x) => x.id === escolha.id); // os da corretora escolhida
    const visto = precoLivre(); // o preço que se está a ver ao carregar
    const o = { visto, moeda: f.moeda, lado: f.lado, tipo: f.tipo, corretora: escolha.id, valor: v, alav, stop: S.cheio, alvo: A.cheio, partes: [...S.partes, ...A.partes].map(({ que, preco, parte }) => ({ que, preco, parte })), preco: f.tipo === 'limite' ? f.preco : null, razao: escolha.razao };
    if (contas.real() && !(await confirmar(o, visto))) return;
    aEnviar = true; atualizar();
    try {
      const x = await contas.abrir(o);
      // Limpa o bilhete, para um segundo toque no botão não abrir outra igual
      for (const e of [eQuanto, ePreco]) e.por(NaN);
      sai.stop.por([]); sai.alvo.por([]);
      mexido = 0;
      abriu(o, x);
    } catch (e) { aviso(e.message, 'erro'); } finally { aEnviar = false; atualizar(); }
  }

  return {
    aMeio: () => aEnviar || ((f.quanto > 0 || [...sai.stop.linhas, ...sai.alvo.linhas].some((l) => l.preco > 0)) && Date.now() - mexido < 600000), // valores escritos há pouco, que ainda não deram ordem nenhuma
    atualizar,
    mudarMoeda(m) {
      if (m === f.moeda) return;
      Object.assign(f, { moeda: m, preco: NaN, corretora: 'auto' });
      ePreco.i.value = ''; sai.stop.por([]); sai.alvo.por([]);
      livros = {}; mudouTamanho(); seguir(); atualizar();
    },
    mostrar(sim) { if (sim === visivel) return; visivel = sim; seguir(); atualizar(); },
    lado(l) { f.lado = l; atualizar(); },
    reiniciar() { livros = {}; mudouTamanho(); seguir(); atualizar(); },
  };
}
