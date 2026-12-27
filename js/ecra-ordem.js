// Bilhete de ordem: lado, tamanho, alavancagem, stop, alvo e em que corretora fica mais barato.
import { el, mira, num, preco, dolar, dolarSinal, pct, pctSinal, lerNumero, paraCampo, casasDoPreco, limitar, aviso } from './util.js';
import { CORRETORAS, corretorasDe, mercadoEm, nomeCorretora, seguirLivro } from './corretoras.js';
import { escolher as escolherCorretora, custoOrdem, meio } from './rota.js';
import { estado } from './loja.js';
import { precoLiquidacao, validarSaidas } from './conta.js';
import * as contas from './contas.js';
import { regua } from './regua.js';

export function ecraOrdem(raiz, { grafico, precoAtual, confirmar, abriu, esconder }) {
  const f = { moeda: '', lado: 'long', tipo: 'mercado', tam: 'valor', quanto: NaN, alav: estado.prefs.alav, preco: NaN, stop: NaN, alvo: NaN, corretora: 'auto' };
  let livros = {}, parar = [], visivel = false, escolha = null, aEnviar = false, mexido = 0; // mexido: quando se escreveu no bilhete pela última vez

  // ---------- Peças ----------
  const segmento = (nome, opcoes, campo, classe = 'seg') => {
    const s = el(`div.${classe}`, { role: 'radiogroup', 'aria-label': nome });
    for (const [v, t, cls] of opcoes) s.append(el(`button${cls ? '.' + cls : ''}`, { role: 'radio', dataset: { v }, onclick: () => { f[campo] = v; if (campo === 'tam') mudouTamanho(); atualizar(); } }, t));
    s.marcar = () => { for (const b of s.children) b.setAttribute('aria-checked', b.dataset.v === f[campo]); };
    return s;
  };
  const sLado = segmento('Direção', [['long', 'Long', 'long'], ['short', 'Short', 'short']], 'lado', 'seg.lado');
  const sTipo = segmento('Tipo de ordem', [['mercado', 'A mercado'], ['limite', 'Limite']], 'tipo', 'abas');
  const sTam = segmento('Como definir o tamanho', [['valor', 'Valor'], ['margem', 'Margem'], ['risco', 'Risco']], 'tam');

  const entrada = (campo, { fim, noGrafico, rotulo }) => {
    const i = el('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', 'aria-label': rotulo, placeholder: '–', oninput: () => { f[campo] = lerNumero(i.value); mexido = Date.now(); atualizar(); } });
    const txt = el('span.fim', {}, fim || '');
    const caixa = el('div.entrada', {}, i, txt, noGrafico && mira(() => noGraficoPara(campo, rotulo)));
    return { caixa, i, txt, por: (x) => { f[campo] = x; i.value = paraCampo(x, casas()); } };
  };
  const casas = () => casasDoPreco(ref() || 1);
  const ePreco = entrada('preco', { rotulo: 'Preço da ordem limite', noGrafico: true });
  const eQuanto = entrada('quanto', { fim: '$', rotulo: 'Tamanho em dólares' });
  const eStop = entrada('stop', { rotulo: 'Preço do stop', noGrafico: true });
  const eAlvo = entrada('alvo', { rotulo: 'Preço do alvo', noGrafico: true });
  const cPreco = el('div.campo', {}, el('span.rotulo', {}, 'Preço da ordem'), ePreco.caixa);
  const fQuanto = el('div.fichas');

  const alcance = el('input', { type: 'range', min: 1, max: 10, step: 1, 'aria-label': 'Alavancagem', oninput: () => { f.alav = Number(alcance.value); atualizar(); } });
  const vAlav = el('output', {}, '');
  const lCorretoras = el('div.corretoras', { role: 'radiogroup', 'aria-label': 'Corretora' });
  const razao = el('p.o-razao'), erro = el('p.o-erro', { role: 'status' }), dl = el('dl.contas'), r = regua();
  const botao = el('button.cta', { onclick: enviar });
  const titulo = el('h2');

  raiz.append(
    el('div.o-topo', {}, titulo, el('button.simples', { onclick: esconder }, 'Fechar')),
    el('div.o-corpo', {}, sLado, sTipo, cPreco,
      el('div.campo', {}, sTam, eQuanto.caixa, fQuanto),
      el('div.alav', {}, el('span.rotulo', {}, 'Alavancagem'), alcance, vAlav),
      el('div.linha-2', {}, el('div.campo', {}, el('span.rotulo', {}, 'Stop'), eStop.caixa), el('div.campo', {}, el('span.rotulo', {}, 'Alvo'), eAlvo.caixa)),
      r.el,
      el('div.campo', {}, el('span.rotulo', {}, 'Corretora, com o custo de abrir e fechar'), lCorretoras, razao), dl),
    el('div.o-fim', {}, erro, botao));

  // ---------- Contas ----------
  const sinal = () => (f.lado === 'long' ? 1 : -1);
  const precoLivre = () => { const v = Object.values(livros).map(meio).filter(Number.isFinite); return v.length ? (Number.isFinite(meio(livros[escolha?.id])) ? meio(livros[escolha.id]) : v[0]) : precoAtual(); };
  const ref = () => (f.tipo === 'limite' && f.preco > 0 ? f.preco : precoLivre());
  function valor() {
    if (!(f.quanto > 0)) return 0;
    if (f.tam === 'valor') return f.quanto;
    if (f.tam === 'margem') return f.quanto * f.alav;
    if (!(f.stop > 0) || !(ref() > 0)) return 0;
    return f.quanto / (Math.abs(ref() - f.stop) / ref() + 0.001); // 0,1% para as duas comissões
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
    for (const s of [sLado, sTipo, sTam]) s.marcar();
    const ids = disponiveis(), v = valor(), p = ref();
    cPreco.hidden = f.tipo !== 'limite';
    // Sem preço na ordem limite, sugere-se o atual. Nunca enquanto se escreve: o "0" e o "0,0" de um 0,09601 ainda valem zero.
    if (f.tipo === 'limite' && !(f.preco > 0) && document.activeElement !== ePreco.i && precoLivre()) ePreco.por(precoLivre());
    const manual = f.corretora !== 'auto' && ids.includes(f.corretora) ? f.corretora : null;
    const teto = Math.max(0, ...(manual ? [manual] : ids).map((id) => mercadoEm(id, f.moeda).lev)) || 10;
    alcance.max = teto; if (f.alav > teto) f.alav = teto;
    alcance.value = f.alav; vAlav.textContent = `${f.alav}x`; alcance.style.setProperty('--p', `${teto > 1 ? ((f.alav - 1) / (teto - 1)) * 100 : 100}%`);
    titulo.textContent = `Abrir ${f.lado} em ${f.moeda}`;

    escolha = escolherCorretora({ livros, ativas: ids, livre: contas.livre, posicoes: contas.posicoes(), folga: estado.prefs.folga, ordem: { moeda: f.moeda, lado: f.lado, valor: v, alav: f.alav, tipo: f.tipo } });
    if (manual) { const x = escolha.lista.find((y) => y.id === manual); Object.assign(escolha, { id: x && !x.nao ? manual : null, razao: x?.nao ? `${nomeCorretora(manual)}: ${x.nao}.` : 'Escolhida por ti.' }); }
    desenharCorretoras(ids, v, manual);

    const id = escolha.id || manual || ids[0], m = id && mercadoEm(id, f.moeda);
    const entradaPx = f.tipo === 'limite' ? p : escolha.lista.find((x) => x.id === id)?.custo?.preco || p;
    const liq = m && p ? precoLiquidacao({ lado: f.lado, entrada: entradaPx, alav: f.alav, corretora: id, moeda: f.moeda }) : 0;
    r.atualizar({ lado: f.lado, entrada: entradaPx, atual: p, stop: f.stop, alvo: f.alvo, liq, casas: casas() });

    const taxas = id ? CORRETORAS[id].taxas : { maker: 0, taker: 0 }, tAbrir = f.tipo === 'limite' ? taxas.maker : taxas.taker;
    const comissoes = (px) => v * tAbrir + v * (px / entradaPx) * taxas.taker;
    const em = (px) => (px > 0 && v ? (sinal() * (px - entradaPx) / entradaPx) * v - comissoes(px) : null);
    const perde = em(f.stop), ganha = em(f.alvo);
    const custo = escolha.lista.find((x) => x.id === id)?.custo;
    const linha = (a, b, cls = '') => el('div', {}, el('dt', {}, a), el(`dd${cls}`, {}, b));
    dl.replaceChildren(...[
      v > 0 && linha('Posição', `${dolar(v)} com ${dolar(v / f.alav)} de margem`),
      custo && linha('Custo de abrir e fechar', `${dolar(custo.total)} (${pct(custo.total / v, 3)})`),
      perde !== null ? linha('Se bater no stop', dolarSinal(perde), '.short') : v > 0 && linha('Sem stop, podes perder até', dolar(v / f.alav), '.short'),
      ganha !== null && linha('Se chegar ao alvo', dolarSinal(ganha), '.long'),
      perde < 0 && ganha > 0 && linha('Ganho por dólar arriscado', num(ganha / -perde, 2) + ' $'),
      liq > 0 && linha('Liquidação aproximada', `${preco(liq, casas())} (${pctSinal(liq / entradaPx - 1, 1)})`),
    ].filter(Boolean));

    let e = '';
    const onde = corretorasDe(f.moeda);
    if (!f.moeda) e = '';
    else if (!ids.length) e = onde.length ? `${f.moeda} não existe nas corretoras que estás a usar. Existe na ${onde.map(nomeCorretora).join(', ')}: muda isso em Conta.` : `Nenhuma corretora da app negoceia ${f.moeda}. Podes vê-la no gráfico, mas não abrir posição.`;
    else if (v > 0 && p) e = validarSaidas(f.lado, entradaPx, { stop: f.stop > 0 ? f.stop : null, alvo: f.alvo > 0 ? f.alvo : null }, liq) || (!escolha.id && (manual ? escolha.razao : Object.keys(livros).length ? 'Nenhuma corretora serve para esta ordem: vê o motivo em cada uma.' : ''));
    else if (f.tam === 'risco' && f.quanto > 0 && !(f.stop > 0)) e = 'Para calcular o tamanho pelo risco, define o stop.';
    erro.textContent = e; erro.hidden = !e;
    botao.className = `cta ${f.lado}`;
    botao.textContent = aEnviar ? 'A enviar…' : f.tipo === 'limite' ? `Pôr ordem ${f.lado} em ${f.moeda}` : `Abrir ${f.lado} em ${f.moeda}`;
    botao.disabled = aEnviar || !!e || !(v > 0) || !escolha.id;
    grafico.rascunho?.([{ preco: f.tipo === 'limite' ? f.preco : 0, cor: 'texto', texto: 'Ordem', tracejada: true }, { preco: f.stop, cor: 'short', texto: 'Stop', tracejada: true }, { preco: f.alvo, cor: 'long', texto: 'Alvo', tracejada: true }],
      // O que as etiquetas de arrastar no gráfico precisam de saber desta ordem. por(que, preço) muda o campo; sem preço, limpa-o.
      p > 0 && { moeda: f.moeda, lado: f.lado, entrada: entradaPx, liq, ordem: f.tipo === 'limite' ? f.preco : null, stop: f.stop, alvo: f.alvo, resultado: em,
        por: (que, px) => { ({ ordem: ePreco, stop: eStop, alvo: eAlvo })[que].por(px ?? NaN); atualizar(); } });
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
      l.e.className = `corretora${auto ? ' escolhida' : ''}${mao ? ' a-mao' : ''}${x?.nao ? ' nao' : ''}`;
      l.e.setAttribute('aria-checked', String(mao || (id === 'auto' && !manual)));
      l.nota.textContent = x?.nao || ''; l.nota.hidden = !x?.nao;
      l.custo.textContent = x?.custo ? dolar(x.custo.total) : x && livros[id] === undefined ? '…' : '';
    }
    const es = ordem.map((id) => linhas.get(id).e);
    if (es.length !== lCorretoras.children.length || es.some((e, k) => lCorretoras.children[k] !== e)) lCorretoras.replaceChildren(...es);
    lCorretoras.hidden = !ids.length;
    razao.textContent = v > 0 ? escolha.razao : ids.length ? 'Escreve um tamanho para comparar os custos.' : '';
  }

  // ---------- Livros de ordens ----------
  function seguir() {
    for (const p of parar) p();
    parar = [];
    if (!visivel || !f.moeda) return;
    const moeda = f.moeda;
    for (const id of disponiveis()) parar.push(seguirLivro(id, moeda, (l) => { if (moeda !== f.moeda) return; livros[id] = l; atualizar(); }));
  }

  async function noGraficoPara(campo, rotulo) {
    const px = await grafico.pedirPreco(`${matchMedia('(pointer: coarse)').matches ? 'Toca' : 'Clica'} no gráfico para escolher: ${rotulo.toLowerCase()}`);
    if (px > 0) { ({ preco: ePreco, stop: eStop, alvo: eAlvo })[campo].por(px); atualizar(); }
  }

  async function enviar() {
    const o = { moeda: f.moeda, lado: f.lado, tipo: f.tipo, corretora: escolha.id, valor: valor(), alav: f.alav, stop: f.stop > 0 ? f.stop : null, alvo: f.alvo > 0 ? f.alvo : null, preco: f.tipo === 'limite' ? f.preco : null, razao: escolha.razao };
    if (contas.real() && !(await confirmar(o, precoLivre()))) return;
    aEnviar = true; atualizar();
    try {
      const x = await contas.abrir(o);
      // Limpa o bilhete, para um segundo toque no botão não abrir outra igual
      for (const e of [eQuanto, eStop, eAlvo, ePreco]) e.por(NaN);
      mexido = 0;
      abriu(o, x);
    } catch (e) { aviso(e.message, 'erro'); } finally { aEnviar = false; atualizar(); }
  }

  return {
    aMeio: () => aEnviar || ((f.quanto > 0 || f.stop > 0 || f.alvo > 0) && Date.now() - mexido < 600000), // valores escritos há pouco, que ainda não deram ordem nenhuma
    atualizar,
    mudarMoeda(m) {
      if (m === f.moeda) return;
      Object.assign(f, { moeda: m, preco: NaN, stop: NaN, alvo: NaN, corretora: 'auto' });
      for (const e of [ePreco, eStop, eAlvo]) e.i.value = '';
      livros = {}; mudouTamanho(); seguir(); atualizar();
    },
    mostrar(sim) { if (sim === visivel) return; visivel = sim; seguir(); atualizar(); },
    lado(l) { f.lado = l; atualizar(); },
    reiniciar() { livros = {}; mudouTamanho(); seguir(); atualizar(); },
  };
}
