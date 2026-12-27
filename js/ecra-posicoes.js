// Posições abertas e ordens à espera. As fechadas estão na aba Resultados.
import { el, mira, preco, dolar, dolarSinal, pct, pctSinal, num, quantidade, duracao, diaHora, lerNumero, paraCampo, casasDoPreco, aviso, ICONES, botaoIcone } from './util.js';
import { CORRETORAS, nomeCorretora } from './corretoras.js';
import { mudou, local, gravarLocal } from './loja.js';
import * as sync from './sincronizar.js';
import { servidor } from './servidor.js';
import * as contas from './contas.js';
import { regua } from './regua.js';

export function ecraPosicoes(raiz, { verMoeda, grafico, caixa, ligarConta }) {
  let aba = 'abertas';
  const seg = el('div.abas', { role: 'radiogroup', 'aria-label': 'O que mostrar' }), total = el('span.p-resumo'), nota = el('div.p-nota', { hidden: true }), corpo = el('div');
  const ABAS = ['abertas', 'ordens'];
  for (const a of ABAS) seg.append(el('button', { role: 'radio', dataset: { a }, onclick: () => { aba = a; desenhar(); } }));
  raiz.append(el('div.p-topo', {}, seg, total), nota, corpo);
  // Diz aqui, onde se dá pela falta das posições, que esta conta não está sincronizada com os outros dispositivos
  function anotar() {
    const l = sync.ligado(), falha = l && local.sync.erro && Date.now() - local.sync.ultima > 60000;
    nota.hidden = contas.real() || !sync.tentou || (l ? !falha : local.sync.calado);
    if (nota.hidden) return;
    nota.replaceChildren(el('span', {}, l ? `Sem sincronizar com os outros dispositivos. ${local.sync.erro}` : 'Esta conta só existe neste browser.'), ...(l ? [] : [
      el('button.mini', { type: 'button', onclick: ligarConta }, 'Ter a mesma em todo o lado'), botaoIcone('fechar', 'Não mostrar mais', () => { local.sync.calado = true; gravarLocal(); anotar(); })]));
  }
  sync.mudouSync.ouvir(anotar);
  let cartoes = new Map(), desenhado = '';

  const DADO = matchMedia('(pointer: coarse)');
  const sinal = (p) => (p.lado === 'long' ? 1 : -1);
  const nomeLado = (p) => (p.lado === 'long' ? 'long' : 'short');
  // Escolha de uma entre várias (botões lado a lado)
  const escolha = (nome, opcoes, atual, aoMudar = () => {}) => {
    const s = el('div.seg', { role: 'radiogroup', 'aria-label': nome }), marcar = () => { [...s.children].forEach((b, i) => b.setAttribute('aria-checked', String(opcoes[i][0] === s.valor))); };
    s.valor = atual;
    s.append(...opcoes.map(([v, t]) => el('button', { type: 'button', role: 'radio', onclick: () => { s.valor = v; marcar(); aoMudar(); } }, t))); marcar();
    return s;
  };
  // Atalhos de um toque por baixo de um campo
  const fichas = (lista) => el('div.fichas', {}, ...lista.filter(Boolean).map(([texto, fn]) => el('button', { type: 'button', onclick: fn }, texto)));

  // ---------- Uma posição ----------
  function cartao(p) {
    const r = regua(), ganho = el('div.p-ganho'), nums = el('dl.p-nums'), casas = casasDoPreco(p.entrada);
    // O stop e o alvo estão sempre à vista, e um toque em cada um abre a janela para o mudar
    const saida = (n, rotulo) => {
      const valor = el('b'), b = el('button.p-saida', { type: 'button', title: `Mudar o ${rotulo.toLowerCase()}`, onclick: () => editar(p, n) }, el('span', {}, rotulo), valor);
      b.insertAdjacentHTML('beforeend', ICONES.lapis);
      return { el: b, por(x) { valor.textContent = x > 0 ? preco(x, casas) : `sem ${rotulo.toLowerCase()}`; valor.className = x > 0 ? (n === 'stop' ? 'short' : 'long') : 'sem'; } };
    };
    const stop = saida('stop', 'Stop'), alvo = saida('alvo', 'Alvo'), fechos = el('div.p-fechos');
    let postas = '';
    const c = el('article.pos', {},
      el('div.p-cab', {}, el('button', { onclick: () => verMoeda(p.moeda), title: 'Ver no gráfico' }, el('b', {}, p.moeda), ' ', el(`span.${p.lado}`, {}, `${p.lado === 'long' ? 'Long' : 'Short'} ${num(p.alav, p.alav % 1 > 0.05 ? 1 : 0)}x`), el('span.s', {}, ` na ${nomeCorretora(p.corretora)}`)), ganho),
      r.el, nums,
      el('div.p-acoes', {}, el('div.p-saidas', {}, stop.el, alvo.el), fechos, el('button.mini.p-fechar', { type: 'button', onclick: () => fecharJanela(p) }, 'Fechar')));
    const linha = (a, b, cls = '') => el('div', {}, el('dt', {}, a), el(`dd${cls}`, {}, b));
    return { el: c, atualizar(q) {
      p = q;
      const m = contas.marca(p), g = contas.ganho(p), liq = contas.liquidacao(p);
      ganho.replaceChildren(...(g ? [el(`b.${g.liquido >= 0 ? 'long' : 'short'}`, {}, dolarSinal(g.liquido)), el('span', {}, `${pctSinal(g.liquido / p.margem, 1)} da margem`)] : [el('span', {}, 'à espera do preço')]));
      r.atualizar({ lado: p.lado, entrada: p.entrada, atual: m, stop: p.stop, alvo: p.alvo, liq, casas });
      nums.replaceChildren(...[linha('Valor', dolar(p.qtd * (m || p.entrada))), linha('Margem', dolar(p.margem)), linha('Moedas', quantidade(p.qtd)), p.aberta && linha('Aberta há', duracao(Date.now() - p.aberta))].filter(Boolean));
      stop.por(p.stop); alvo.por(p.alvo);
      // As ordens de fecho à espera. Só se refazem quando mudam, para um toque no x não se perder quando chega um preço.
      const os = contas.fechos(p), marca = JSON.stringify(os.map((o) => [o.id, o.preco, o.qtd])) + p.qtd;
      if (marca !== postas) {
        postas = marca;
        fechos.replaceChildren(...os.map((o) => el('div.p-fecho', {}, el('span', {}, 'Fecha ', el('b', {}, pct(Math.min(1, o.qtd / p.qtd), 0)), ' a ', el('b', {}, preco(o.preco, casas))),
          botaoIcone('fechar', `Cancelar a ordem de fecho a ${preco(o.preco, casas)}`, async () => { try { await contas.cancelar(o); aviso(`Ordem de fecho de ${p.moeda} cancelada.`); } catch (e) { aviso(e.message, 'erro'); } }))));
        fechos.hidden = !os.length;
      }
    } };
  }

  // ---------- Fechar: a mercado ou com uma ordem a limite ----------
  function fecharJanela(p, antes = {}) {
    const casas = casasDoPreco(p.entrada), s = sinal(p), longo = p.lado === 'long';
    const erro = el('p.o-erro'), nota = el('small.s');
    const campo = el('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', value: antes.preco > 0 ? paraCampo(antes.preco, casas) : '', placeholder: 'preço', 'aria-label': 'Preço da ordem', oninput: () => dizer() });
    const como = escolha('Como fechar', [['mercado', 'A mercado'], ['limite', 'A limite']], antes.tipo || 'mercado', () => dizer());
    const quanto = escolha('Quanto fechar', [[0.25, '25 %'], [0.5, '50 %'], [0.75, '75 %'], [1, '100 %']], antes.fracao || 1, () => dizer());
    const longe = (d) => { const m = contas.marca(p); if (!m) return; campo.value = paraCampo(Number((m * (1 + s * d)).toFixed(casas)), casas); dizer(); };
    const noGrafico = mira(async () => {
      const guardado = { tipo: 'limite', fracao: quanto.valor };
      caixa.fechar(); verMoeda(p.moeda);
      const px = await grafico.pedirPreco(`${DADO.matches ? 'Toca' : 'Clica'} no preço a que queres fechar`);
      const agora = contas.posicoes().find((x) => x.id === p.id);
      if (agora) fecharJanela(agora, { ...guardado, preco: px > 0 ? px : undefined });
    });
    const limite = el('div.campo', {}, el('span.rotulo', {}, `Preço (${longo ? 'acima' : 'abaixo'} do atual)`), el('div.entrada', {}, campo, noGrafico),
      fichas([0.005, 0.01, 0.02, 0.05].map((d) => [`${longo ? '+' : '−'}${num(d * 100, d < 0.01 ? 1 : 0)} %`, () => longe(d)])));
    let botao = null;
    function dizer() {
      const m = contas.marca(p), aLimite = como.valor === 'limite', fr = quanto.valor, px = aLimite ? lerNumero(campo.value) : m, qtd = p.qtd * fr;
      limite.hidden = !aLimite; erro.textContent = '';
      if (botao) botao.textContent = aLimite ? (px > 0 ? `Pôr ordem a ${preco(px, casas)}` : 'Pôr ordem') : `Fechar ${fr === 1 ? 'tudo' : pct(fr, 0)} a mercado`;
      if (!(px > 0)) { nota.textContent = aLimite ? `${quantidade(qtd)} ${p.moeda}. Escolhe o preço a que queres fechar.` : 'À espera do preço.'; return; }
      const taxa = CORRETORAS[p.corretora]?.taxas?.[aLimite ? 'maker' : 'taker'] ?? 0, bruto = s * (px - p.entrada) * qtd, comissao = px * qtd * taxa;
      nota.textContent = `${quantidade(qtd)} ${p.moeda} (${dolar(px * qtd)}). Resultado estimado: ${dolarSinal(bruto - comissao)}, já com a comissão${aLimite ? '' : '. O preço certo é o do livro de ordens na altura'}.`;
    }
    const d = caixa.abrir(`Fechar ${p.moeda} ${nomeLado(p)}`, [
      el('p.s', {}, `${p.lado === 'long' ? 'Long' : 'Short'} de ${quantidade(p.qtd)} ${p.moeda} na ${nomeCorretora(p.corretora)}, aberto a ${preco(p.entrada, casas)}.${contas.real() ? ` ${contas.quemPaga(p.corretora)}` : ''}`),
      como, el('div.campo', {}, el('span.rotulo', {}, 'Quanto'), quanto), limite, nota, erro,
    ], [['Cancelar'], ['Fechar', async () => {
      const fr = quanto.valor, dizerFr = fr === 1 ? 'tudo' : pct(fr, 0);
      try {
        if (como.valor === 'limite') {
          const px = lerNumero(campo.value);
          if (!(px > 0)) throw new Error('Escreve o preço a que queres fechar, ou escolhe-o no gráfico.');
          await contas.fecharLimite(p, { preco: px, fracao: fr });
          aviso(`Ordem posta: fechar ${fr === 1 ? 'tudo' : dizerFr} de ${p.moeda} a ${preco(px, casas)}.`, 'bom');
        } else {
          const x = await contas.fechar(p, fr);
          if (!contas.real()) { const u = x.eventos.at(-1); aviso(`${p.moeda}: fechaste ${dizerFr} a ${preco(u.preco)}, ${dolarSinal(u.pnl - u.comissao)}.`, u.pnl >= u.comissao ? 'bom' : 'mau'); } else aviso(`Ordem para fechar ${dizerFr} enviada.`);
        }
      } catch (e) { erro.textContent = e.message; return false; }
      return true;
    }]]);
    botao = d.querySelector('.d-fim .cta');
    dizer();
  }

  // ---------- Mudar o stop e o alvo de uma posição já aberta ----------
  function editar(p, foco) {
    const casas = casasDoPreco(p.entrada), v = { stop: p.stop, alvo: p.alvo }, s = sinal(p), erro = el('p.o-erro');
    const campo = (n, rotulo) => {
      const i = el('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', value: paraCampo(v[n] ?? NaN, casas), placeholder: 'sem ' + rotulo.toLowerCase(), 'aria-label': rotulo, oninput: () => { v[n] = lerNumero(i.value) || null; dizer(); } });
      const nota = el('small.s');
      const por = (x) => { v[n] = x > 0 ? Number(x.toFixed(casas)) : null; i.value = v[n] ? paraCampo(v[n], casas) : ''; erro.textContent = ''; dizer(); };
      // Distância ao preço atual: o stop para o lado da perda, o alvo para o lado do ganho
      const longe = (d) => { const m = contas.marca(p); if (!m) return; por(m * (1 + (n === 'stop' ? -1 : 1) * s * d)); };
      const atalhos = n === 'stop'
        ? [['Na entrada', () => { const m = contas.marca(p), x = contas.semPerda(p); if (!m || s * (m - x) <= 0) { erro.textContent = `Ainda não dá para pôr o stop na entrada: o preço tem de passar de ${preco(x, casas)}, que já cobre as comissões.`; return; } por(x); }],
          ...[0.01, 0.02, 0.05].map((d) => [`${num(d * 100, 0)} %`, () => longe(d)]), ['Tirar', () => por(null)]]
        : [...[0.01, 0.02, 0.05, 0.1].map((d) => [`${num(d * 100, 0)} %`, () => longe(d)]), ['Tirar', () => por(null)]];
      return { n, i, nota, el: el('div.campo', {}, el('span.rotulo', {}, rotulo), el('div.entrada', {}, i, mira(async () => {
        caixa.fechar(); verMoeda(p.moeda);
        const px = await grafico.pedirPreco(`${DADO.matches ? 'Toca' : 'Clica'} no gráfico para escolher: ${rotulo.toLowerCase()}`);
        if (px > 0) { try { await contas.ajustar(p, { [n]: px }); aviso(`${rotulo} de ${p.moeda} em ${preco(px)}.`, 'bom'); } catch (e) { aviso(e.message, 'erro'); } }
      })), fichas(atalhos), nota) };
    };
    const cs = campo('stop', 'Stop'), ca = campo('alvo', 'Alvo');
    const dizer = () => { for (const c of [cs, ca]) { const x = v[c.n]; c.nota.textContent = x > 0 ? `${dolarSinal(s * (x - p.entrada) * p.qtd)} sem comissões, a ${pctSinal(x / (contas.marca(p) || p.entrada) - 1)} do preço` : ''; } };
    dizer();
    caixa.abrir(`Stop e alvo de ${p.moeda}`, [el('p.s', {}, `${p.lado === 'long' ? 'Long' : 'Short'} aberto a ${preco(p.entrada, casas)}. As percentagens contam a partir do preço atual. O stop e o alvo disparam pelo preço mark, o preço de referência da corretora.`), cs.el, ca.el, erro],
      [['Cancelar'], ['Guardar', async () => {
        try { await contas.ajustar(p, { stop: v.stop || null, alvo: v.alvo || null }); aviso(`Stop e alvo de ${p.moeda} guardados.`, 'bom'); } catch (e) { erro.textContent = e.message; return false; }
        return true;
      }]]);
    // No computador o campo em que se tocou fica logo pronto a escrever; no telemóvel não, para o teclado não tapar os atalhos
    if (!DADO.matches) { const c = foco === 'alvo' ? ca : cs; c.i.focus(); c.i.select(); }
  }

  // ---------- Listas ----------
  const chave = (p) => `${p.id}|${p.lado}|${num(p.alav, 1)}`; // o que está escrito no topo do cartão
  function desenhar() {
    anotar();
    const ps = contas.posicoes(), os = contas.ordens();
    const nomes = { abertas: `Abertas${ps.length ? ` (${ps.length})` : ''}`, ordens: `Ordens${os.length ? ` (${os.length})` : ''}` };
    for (const b of seg.children) { b.textContent = nomes[b.dataset.a]; b.setAttribute('aria-checked', b.dataset.a === aba); }
    // Só se refaz o que mudou: as contas reais leem-se de cinco em cinco segundos e um toque a meio disso perdia-se
    const marca = `${aba}|${contas.real()}|${servidor.erro}|${aba === 'abertas' ? ps.map(chave) : JSON.stringify(os)}`;
    if (marca === desenhado) return numeros();
    desenhado = marca;
    if (aba === 'abertas') {
      const antes = cartoes;
      cartoes = new Map(ps.map((p) => [chave(p), antes.get(chave(p)) || cartao(p)]));
      corpo.replaceChildren(ps.length ? el('div.p-lista', {}, ...[...cartoes.values()].map((c) => c.el)) : el('p.vazio', {}, contas.real() && servidor.erro ? servidor.erro : 'Não tens posições abertas. Escolhe uma moeda e abre um long ou um short: aparece aqui com o stop, o alvo e a liquidação à escala.'));
    } else {
      // As de entrada abrem uma posição; as de fecho (tipo 'fecho') fecham parte de uma que já existe
      corpo.replaceChildren(os.length ? el('div.fechadas', {}, ...os.map((o) => el('div.fechada', {}, el('span', {}, el('button.f-moeda', { type: 'button', title: 'Ver no gráfico', onclick: () => verMoeda(o.moeda) }, el('b', {}, o.moeda)), ' ', o.tipo === 'fecho' ? 'Fechar ' : '', el(`span.${o.lado}`, {}, o.tipo === 'fecho' ? o.lado : o.lado === 'long' ? 'Long' : 'Short'), ` a ${preco(o.preco)}`), el('button.mini', { onclick: async () => { try { await contas.cancelar(o); aviso(`Ordem de ${o.moeda} cancelada.`); } catch (e) { aviso(e.message, 'erro'); } } }, 'Cancelar'),
        el('span.s', {}, o.tipo === 'fecho' ? `${quantidade(o.qtd)} ${o.moeda} na ${nomeCorretora(o.corretora)}` : `${dolar(o.valor)} a ${num(o.alav, 0)}x na ${nomeCorretora(o.corretora)}`), el('span.s', {}, o.criada ? diaHora(o.criada) : ''))))
        : el('p.vazio', {}, 'Não tens ordens limite à espera.'));
    }
    numeros();
  }
  function numeros() {
    const ps = contas.posicoes();
    for (const p of ps) cartoes.get(chave(p))?.atualizar(p);
    const g = ps.map(contas.ganho).filter(Boolean).reduce((s, x) => s + x.liquido, 0);
    total.textContent = ps.length ? `Em aberto: ${dolarSinal(g)}` : '';
  }
  mudou.ouvir(desenhar);
  servidor.mudou.ouvir(() => { if (contas.real()) desenhar(); });
  desenhar();
  return { desenhar, numeros };
}
