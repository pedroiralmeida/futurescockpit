// Posições abertas, ordens à espera e histórico.
import { el, mira, preco, dolar, dolarSinal, pct, pctSinal, num, quantidade, duracao, diaHora, lerNumero, paraCampo, casasDoPreco, aviso } from './util.js';
import { nomeCorretora } from './corretoras.js';
import { mudou } from './loja.js';
import { servidor } from './servidor.js';
import * as contas from './contas.js';
import { resumo } from './conta.js';
import { regua } from './regua.js';

const MOTIVOS = { stop: 'saiu no stop', alvo: 'chegou ao alvo', liquidada: 'liquidada', 'fechada por ti': 'fechada por ti' };

export function ecraPosicoes(raiz, { verMoeda, grafico, caixa }) {
  let aba = 'abertas';
  const seg = el('div.seg', { role: 'radiogroup', 'aria-label': 'O que mostrar' }), total = el('span.p-resumo'), corpo = el('div');
  const ABAS = ['abertas', 'ordens', 'historico'];
  for (const a of ABAS) seg.append(el('button', { role: 'radio', dataset: { a }, onclick: () => { aba = a; desenhar(); } }));
  raiz.append(el('div.p-topo', {}, seg, total), corpo);
  let cartoes = new Map(), desenhado = '';

  // ---------- Uma posição ----------
  function cartao(p) {
    const r = regua(), ganho = el('div.p-ganho'), nums = el('dl.p-nums');
    const ocupar = (fn) => async (e) => {
      const b = e.currentTarget; b.disabled = true;
      try { await fn(); } catch (x) { aviso(x.message, 'erro'); } finally { b.disabled = false; }
    };
    const fecharParte = (fr, dizer) => ocupar(async () => {
      if (contas.real() && !(await caixa.perguntar(`Fechar ${dizer} da posição`, `${p.moeda} ${p.lado} na ${nomeCorretora(p.corretora)}. É uma ordem a mercado. ${contas.quemPaga(p.corretora)}`, `Fechar ${dizer}`))) return;
      const x = await contas.fechar(p, fr);
      if (!contas.real()) { const u = x.eventos.at(-1); aviso(`${p.moeda}: fechaste ${dizer} a ${preco(u.preco)}, ${dolarSinal(u.pnl - u.comissao)}.`, u.pnl >= u.comissao ? 'bom' : 'mau'); } else aviso(`Ordem para fechar ${dizer} enviada.`);
    });
    const naEntrada = ocupar(async () => {
      const m = contas.marca(p), alvo = contas.semPerda(p), s = p.lado === 'long' ? 1 : -1;
      if (!m || s * (m - alvo) <= 0) throw new Error(`Ainda não dá: o preço tem de passar de ${preco(alvo)}, que já cobre as comissões.`);
      await contas.ajustar(p, { stop: alvo });
      aviso(`Stop de ${p.moeda} em ${preco(alvo)}: se lá voltar, sais sem perder.`, 'bom');
    });
    const c = el('article.pos', {},
      el('div.p-cab', {}, el('button', { onclick: () => verMoeda(p.moeda), title: 'Ver no gráfico' }, el('b', {}, p.moeda), ' ', el(`span.${p.lado}`, {}, `${p.lado === 'long' ? 'Long' : 'Short'} ${num(p.alav, p.alav % 1 > 0.05 ? 1 : 0)}x`), el('span.s', {}, ` na ${nomeCorretora(p.corretora)}`)), ganho),
      r.el, nums,
      el('div.p-acoes', {}, el('button.mini', { onclick: fecharParte(0.25, '25%') }, 'Fechar 25%'), el('button.mini', { onclick: fecharParte(0.5, '50%') }, '50%'), el('button.mini', { onclick: fecharParte(1, 'tudo') }, 'Tudo'),
        el('button.mini', { onclick: naEntrada }, 'Stop na entrada'), el('button.mini', { onclick: () => editar(p) }, 'Stop e alvo')));
    const casas = casasDoPreco(p.entrada);
    const linha = (a, b, cls = '') => el('div', {}, el('dt', {}, a), el(`dd${cls}`, {}, b));
    return { el: c, atualizar(q) {
      p = q;
      const m = contas.marca(p), g = contas.ganho(p), liq = contas.liquidacao(p);
      ganho.replaceChildren(...(g ? [el(`b.${g.liquido >= 0 ? 'long' : 'short'}`, {}, dolarSinal(g.liquido)), el('span', {}, `${pctSinal(g.liquido / p.margem, 1)} da margem`)] : [el('span', {}, 'à espera do preço')]));
      r.atualizar({ lado: p.lado, entrada: p.entrada, atual: m, stop: p.stop, alvo: p.alvo, liq, casas });
      nums.replaceChildren(...[linha('Valor', dolar(p.qtd * (m || p.entrada))), linha('Margem', dolar(p.margem)), linha('Moedas', quantidade(p.qtd)), p.aberta && linha('Aberta há', duracao(Date.now() - p.aberta))].filter(Boolean));
    } };
  }

  // Mudar o stop e o alvo de uma posição já aberta
  function editar(p) {
    const casas = casasDoPreco(p.entrada), v = { stop: p.stop, alvo: p.alvo };
    const campo = (n, rotulo) => {
      const i = el('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', value: paraCampo(v[n] ?? NaN, casas), placeholder: 'sem ' + rotulo.toLowerCase(), 'aria-label': rotulo, oninput: () => { v[n] = lerNumero(i.value) || null; dizer(); } });
      const nota = el('small.s');
      return { n, i, nota, el: el('div.campo', {}, el('span.rotulo', {}, rotulo), el('div.entrada', {}, i, mira(async () => {
        caixa.fechar(); verMoeda(p.moeda);
        const px = await grafico.pedirPreco(`Toca no gráfico para escolher: ${rotulo.toLowerCase()}`);
        if (px > 0) { try { await contas.ajustar(p, { [n]: px }); aviso(`${rotulo} de ${p.moeda} em ${preco(px)}.`, 'bom'); } catch (e) { aviso(e.message, 'erro'); } }
      })), nota) };
    };
    const cs = campo('stop', 'Stop'), ca = campo('alvo', 'Alvo');
    const dizer = () => { for (const c of [cs, ca]) { const x = v[c.n], s = p.lado === 'long' ? 1 : -1; c.nota.textContent = x > 0 ? `${dolarSinal(s * (x - p.entrada) * p.qtd)} sem comissões, a ${pctSinal(x / (contas.marca(p) || p.entrada) - 1)} do preço` : ''; } };
    dizer();
    const erro = el('p.o-erro');
    caixa.abrir(`Stop e alvo de ${p.moeda}`, [el('p.s', {}, `${p.lado === 'long' ? 'Long' : 'Short'} aberto a ${preco(p.entrada, casas)}. O stop e o alvo disparam pelo preço mark, o preço de referência da corretora.`), cs.el, ca.el, erro],
      [['Cancelar'], ['Guardar', async () => {
        try { await contas.ajustar(p, { stop: v.stop || null, alvo: v.alvo || null }); aviso(`Stop e alvo de ${p.moeda} guardados.`, 'bom'); } catch (e) { erro.textContent = e.message; return false; }
        return true;
      }]]);
  }

  // ---------- Listas ----------
  const chave = (p) => `${p.id}|${p.lado}|${num(p.alav, 1)}`; // o que está escrito no topo do cartão
  function desenhar() {
    const ps = contas.posicoes(), os = contas.ordens(), hs = contas.historico();
    const nomes = { abertas: `Abertas${ps.length ? ` (${ps.length})` : ''}`, ordens: `Ordens${os.length ? ` (${os.length})` : ''}`, historico: 'Histórico' };
    for (const b of seg.children) { b.textContent = nomes[b.dataset.a]; b.setAttribute('aria-checked', b.dataset.a === aba); }
    // Só se refaz o que mudou: as contas reais leem-se de cinco em cinco segundos e um toque a meio disso perdia-se
    const marca = `${aba}|${contas.real()}|${servidor.erro}|${aba === 'abertas' ? ps.map(chave) : JSON.stringify(aba === 'ordens' ? os : hs.slice(0, 200))}`;
    if (marca === desenhado) return numeros();
    desenhado = marca;
    if (aba === 'abertas') {
      const antes = cartoes;
      cartoes = new Map(ps.map((p) => [chave(p), antes.get(chave(p)) || cartao(p)]));
      corpo.replaceChildren(ps.length ? el('div.p-lista', {}, ...[...cartoes.values()].map((c) => c.el)) : el('p.vazio', {}, contas.real() && servidor.erro ? servidor.erro : 'Não tens posições abertas. Escolhe uma moeda e abre um long ou um short: aparece aqui com o stop, o alvo e a liquidação à escala.'));
    } else if (aba === 'ordens') {
      corpo.replaceChildren(os.length ? el('div.fechadas', {}, ...os.map((o) => el('div.fechada', {}, el('span', {}, el('b', {}, o.moeda), ' ', el(`span.${o.lado}`, {}, o.lado === 'long' ? 'Long' : 'Short'), ` a ${preco(o.preco)}`), el('button.mini', { onclick: async () => { try { await contas.cancelar(o); aviso(`Ordem de ${o.moeda} cancelada.`); } catch (e) { aviso(e.message, 'erro'); } } }, 'Cancelar'),
        el('span.s', {}, `${dolar(o.valor)} a ${num(o.alav, 0)}x na ${nomeCorretora(o.corretora)}`), el('span.s', {}, o.criada ? diaHora(o.criada) : ''))))
        : el('p.vazio', {}, 'Não tens ordens limite à espera.'));
    } else if (contas.real()) {
      corpo.replaceChildren(el('p.vazio', {}, 'O histórico da conta real ainda não está na app. Por agora vê-se no site de cada corretora.'));
    } else {
      corpo.replaceChildren(hs.length ? el('div.fechadas', {}, ...hs.slice(0, 200).map((p) => {
        const l = p.realizado - p.comissoes;
        return el('div.fechada', {}, el('span', {}, el('b', {}, p.moeda), ' ', el(`span.${p.lado}`, {}, p.lado === 'long' ? 'Long' : 'Short'), ` ${preco(p.entrada)} a ${preco(p.saida)}`), el(`b.${l >= 0 ? 'long' : 'short'}`, {}, dolarSinal(l)),
          el('span.s', {}, `${MOTIVOS[p.motivo] || p.motivo} na ${nomeCorretora(p.corretora)}, ${duracao(p.fechada - p.aberta)}${p.eventos.at(-1)?.estimado ? ', com a app fechada' : ''}`), el('span.s', {}, diaHora(p.fechada)));
      })) : el('p.vazio', {}, 'Ainda não fechaste nenhuma posição.'));
    }
    numeros();
  }
  function numeros() {
    const ps = contas.posicoes();
    for (const p of ps) cartoes.get(chave(p))?.atualizar(p);
    if (aba === 'historico' && !contas.real()) {
      const r = resumo();
      total.textContent = r.n ? `${r.n} ${r.n === 1 ? 'fechada' : 'fechadas'}, ${pct(r.ganhos / r.n, 0)} com ganho, ${dolarSinal(r.total)} depois de ${dolar(r.comissoes)} em comissões` : '';
    } else {
      const g = ps.map(contas.ganho).filter(Boolean).reduce((s, x) => s + x.liquido, 0);
      total.textContent = ps.length ? `Em aberto: ${dolarSinal(g)}` : '';
    }
  }
  mudou.ouvir(desenhar);
  servidor.mudou.ouvir(() => { if (contas.real()) desenhar(); });
  desenhar();
  return { desenhar, numeros };
}
